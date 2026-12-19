'use strict';

const os = require('node:os');
const net = require('node:net');
const dgram = require('node:dgram');

function getLocalIps() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push({ iface: name, address: info.address });
      }
    }
  }
  const preferred = ips.find((i) => i.address.startsWith('192.168.'))
    || ips.find((i) => i.address.startsWith('10.'))
    || ips[0]
    || { iface: 'loopback', address: '127.0.0.1' };
  return { primary: preferred.address, all: ips };
}

async function getPublicIp(timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.ipify.org?format=json', {
      signal: controller.signal,
      headers: { 'User-Agent': 'McHub/0.1.0 (https://github.com/Kimi-Nady11/McHub)' },
    });
    if (!res.ok) return { ok: false, ip: null, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, ip: String(data.ip || '').trim() || null };
  } catch (err) {
    return { ok: false, ip: null, error: err?.name === 'AbortError' ? 'Lookup timed out' : (err?.message || 'Offline') };
  } finally {
    clearTimeout(timer);
  }
}

function checkPortAvailable(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const p = Number(port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      return resolve({ free: false, port: p, error: 'Port must be between 1 and 65535' });
    }
    const server = net.createServer();
    server.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        resolve({ free: false, port: p, error: `Port ${p} is already in use by another process` });
      } else {
        resolve({ free: false, port: p, error: err?.message || `Unable to bind port ${p}` });
      }
    });
    server.once('listening', () => {
      server.close(() => resolve({ free: true, port: p }));
    });
    server.listen(p, host);
  });
}

function discoverUpnpIgd(timeoutMs = 2800) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      try { socket.close(); } catch { /* ignore */ }
      resolve(val);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    socket.on('message', (msg) => {
      const text = msg.toString('utf8');
      const locMatch = text.match(/LOCATION:\s*(http[^\r\n]+)/i);
      const stMatch = text.match(/ST:\s*([^\r\n]+)/i);
      if (locMatch) {
        clearTimeout(timer);
        finish({ location: locMatch[1].trim(), serviceType: stMatch ? stMatch[1].trim() : '' });
      }
    });

    const msg = Buffer.from([
      'M-SEARCH * HTTP/1.1',
      'HOST: 239.255.255.250:1900',
      'MAN: "ssdp:discover"',
      'MX: 2',
      'ST: urn:schemas-upnp-org:device:InternetGatewayDevice:1',
      '',
      '',
    ].join('\r\n'));

    socket.bind(() => {
      try {
        socket.send(msg, 0, msg.length, 1900, '239.255.255.250');
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  });
}

async function attemptUpnpMapping({ port, description = 'Mc Hub Minecraft Server', action = 'test' }) {
  const local = getLocalIps();
  const igd = await discoverUpnpIgd(2600);
  if (!igd) {
    return {
      ok: false,
      status: 'no-igd',
      message: 'No UPnP router responded on the local network. Enable UPnP in router settings or forward TCP/UDP port manually.',
      localIp: local.primary,
      port: Number(port),
    };
  }

  try {
    const descRes = await fetch(igd.location, { signal: AbortSignal.timeout(3000) });
    const xml = await descRes.text();
    const serviceMatch = xml.match(/<serviceType>(urn:schemas-upnp-org:service:WAN(?:IP|PPP)Connection:\d+)<\/serviceType>[\s\S]*?<controlURL>([^<]+)<\/controlURL>/i);
    if (!serviceMatch) {
      return {
        ok: false,
        status: 'no-service',
        message: 'Router answered SSDP but did not advertise WANIPConnection/WANPPPConnection.',
        localIp: local.primary,
        port: Number(port),
      };
    }

    const serviceType = serviceMatch[1];
    const controlUrl = new URL(serviceMatch[2].trim(), igd.location).toString();
    if (action === 'test') {
      return {
        ok: true,
        status: 'ready',
        message: `UPnP gateway found (${serviceType}). Ready to map port ${port} → ${local.primary}.`,
        localIp: local.primary,
        port: Number(port),
        gateway: igd.location,
      };
    }

    const soapBody = action === 'delete'
      ? `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:DeletePortMapping xmlns:u="${serviceType}"><NewRemoteHost></NewRemoteHost><NewExternalPort>${Number(port)}</NewExternalPort><NewProtocol>TCP</NewProtocol></u:DeletePortMapping></s:Body></s:Envelope>`
      : `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:AddPortMapping xmlns:u="${serviceType}"><NewRemoteHost></NewRemoteHost><NewExternalPort>${Number(port)}</NewExternalPort><NewProtocol>TCP</NewProtocol><NewInternalPort>${Number(port)}</NewInternalPort><NewInternalClient>${local.primary}</NewInternalClient><NewEnabled>1</NewEnabled><NewPortMappingDescription>${description}</NewPortMappingDescription><NewLeaseDuration>0</NewLeaseDuration></u:AddPortMapping></s:Body></s:Envelope>`;

    const soapAction = `"${serviceType}#${action === 'delete' ? 'DeletePortMapping' : 'AddPortMapping'}"`;
    const soapRes = await fetch(controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: soapAction,
      },
      body: soapBody,
      signal: AbortSignal.timeout(4000),
    });

    if (soapRes.ok) {
      return {
        ok: true,
        status: action === 'delete' ? 'removed' : 'mapped',
        message: action === 'delete'
          ? `Removed UPnP mapping for port ${port}.`
          : `Mapped TCP port ${port} → ${local.primary} via UPnP.`,
        localIp: local.primary,
        port: Number(port),
      };
    }
    return {
      ok: false,
      status: 'rejected',
      message: `Router rejected UPnP ${action} request (HTTP ${soapRes.status}). Check router UPnP permissions.`,
      localIp: local.primary,
      port: Number(port),
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message: `UPnP request failed: ${err?.message || 'Unknown error'}`,
      localIp: local.primary,
      port: Number(port),
    };
  }
}

module.exports = {
  getLocalIps,
  getPublicIp,
  checkPortAvailable,
  attemptUpnpMapping,
};
