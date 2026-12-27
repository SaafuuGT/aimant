'use strict';
/** Présente un appareil node-hid comme un « HIDDevice » du navigateur, pour la bibliothèque OpenMouse. */

/** Lit du descripteur ce que les pilotes consultent : collections et rapports. */
function parseDescriptor(bytes) {
  const top = [];
  const stack = [];
  const global = { usagePage: 0, size: 0, count: 0, id: 0 };
  let usage = null;
  for (let i = 0; i < bytes.length;) {
    const head = bytes[i];
    if (head === 0xfe) { i += 3 + (bytes[i + 1] || 0); continue; }
    const len = [0, 1, 2, 4][head & 3];
    let v = 0;
    for (let j = 0; j < len; j++) v += (bytes[i + 1 + j] || 0) * 256 ** j;
    i += 1 + len;
    const tag = head & 0xfc;
    if (tag === 0x04) global.usagePage = v;
    else if (tag === 0x74) global.size = v;
    else if (tag === 0x94) global.count = v;
    else if (tag === 0x84) global.id = v;
    else if (tag === 0x08) usage ??= v;
    else if (tag === 0xa0) {
      const c = { usagePage: global.usagePage, usage: usage ?? 0, inputReports: [], outputReports: [], featureReports: [], children: [] };
      (stack.length ? stack[stack.length - 1].children : top).push(c);
      stack.push(c);
      usage = null;
    } else if (tag === 0xc0) { stack.pop(); usage = null; } else if (tag === 0x80 || tag === 0x90 || tag === 0xb0) {
      const list = stack[0]?.[tag === 0x80 ? 'inputReports' : tag === 0x90 ? 'outputReports' : 'featureReports'];
      if (list) {
        let report = list.find((r) => r.reportId === global.id);
        if (!report) list.push(report = { reportId: global.id, items: [] });
        report.items.push({ reportSize: global.size, reportCount: global.count });
      }
      usage = null;
    }
  }
  return top;
}

const reportBytes = (collections, kind, id) => {
  for (const c of collections) {
    const r = c[kind].find((x) => x.reportId === id);
    if (r) return Math.ceil(r.items.reduce((n, x) => n + x.reportSize * x.reportCount, 0) / 8);
    const inner = reportBytes(c.children, kind, id);
    if (inner) return inner;
  }
  return 0;
};

const bytesOf = (data) => Buffer.from(ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);

class NodeHidDevice {
  constructor(HID, info, onLost = () => {}) {
    this.HID = HID;
    this.path = info.path;
    this.vendorId = info.vendorId;
    this.productId = info.productId;
    this.productName = info.product || '';
    this.onLost = onLost;
    this.listeners = new Set();
    this.opened = false;
    const probe = new HID.HID(info.path);
    try { this.collections = parseDescriptor(probe.getReportDescriptor()); } finally { probe.close(); }
    this.numbered = JSON.stringify(this.collections).includes('"reportId":1') || /"reportId":[1-9]/.test(JSON.stringify(this.collections));
  }

  async open() {
    if (this.opened) return;
    this.dev = await this.HID.HIDAsync.open(this.path);
    this.opened = true;
    this.dev.on('error', () => this.onLost());
    this.dev.on('data', (d) => {
      const b = Buffer.from(d);
      const reportId = this.numbered ? b[0] : 0;
      const body = Uint8Array.from(this.numbered ? b.subarray(1) : b);
      for (const fn of this.listeners) fn({ device: this, reportId, data: new DataView(body.buffer) });
    });
  }

  async close() {
    if (!this.opened) return;
    this.opened = false;
    this.listeners.clear();
    try { await this.dev.close(); } catch { /* déjà débranché */ }
  }

  addEventListener(type, fn) { if (type === 'inputreport') this.listeners.add(fn); }
  removeEventListener(type, fn) { if (type === 'inputreport') this.listeners.delete(fn); }

  async sendReport(reportId, data) { await this.dev.write(Buffer.concat([Buffer.from([reportId]), bytesOf(data)])); }
  async sendFeatureReport(reportId, data) { await this.dev.sendFeatureReport(Buffer.concat([Buffer.from([reportId]), bytesOf(data)])); }
  async receiveFeatureReport(reportId) {
    const size = reportBytes(this.collections, 'featureReports', reportId) || 64;
    const b = Buffer.from(await this.dev.getFeatureReport(reportId, size + 1));
    // Comme dans un navigateur : le numéro 0 n'apparaît pas dans la réponse.
    return new DataView(Uint8Array.from(reportId === 0 ? b.subarray(1) : b).buffer);
  }
}

module.exports = { NodeHidDevice, parseDescriptor };
