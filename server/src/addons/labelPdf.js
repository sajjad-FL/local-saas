// The Silk Mark label as a PDF, drawn on the server with pdfkit. Phones used to print it
// from HTML in a WebView, which took a long time and often never finished on Android;
// this takes a few milliseconds. Layout matches the app's old label HTML (in points).
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

const template = readFileSync(new URL('./assets/silk-mark-label-template-pdf.jpg', import.meta.url));

const W = 570.5;          // page and label width
const LABEL_H = 1250;     // the official label artwork
const GAP = 28;           // space between label and the product band
const META_H = 280;       // product name + colour band
const PAGE_H = LABEL_H + GAP + META_H;
const HEX = /^#[0-9a-f]{3,8}$/i;
const RAINBOW = ['#E53935', '#FB8C00', '#FDD835', '#43A047', '#1E88E5', '#8E24AA'];

function drawQr(doc, url) {
  // same placement as the HTML: 66.5% down, 8% in, 70% wide, 2-module quiet zone
  const size = W * 0.7;
  const x0 = W * 0.08;
  const y0 = LABEL_H * 0.665;
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const cell = size / (n + 4);
  doc.rect(x0, y0, size, size).fill('#e3e8ee');
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.modules.get(r, c)) doc.rect(x0 + (c + 2) * cell, y0 + (r + 2) * cell, cell, cell);
    }
  }
  doc.fill('#111513');
}

function drawSerial(doc, serial) {
  // box 76% in, 71% down, 22% x 24%; the text reads bottom-to-top
  const bx = W * 0.76;
  const by = LABEL_H * 0.71;
  const bw = W * 0.22;
  const bh = LABEL_H * 0.24;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  doc.save();
  doc.rotate(-90, { origin: [cx, cy] });
  doc.font('Helvetica-Bold').fontSize(30).fillColor('#090d0c');
  doc.text(serial, cx - bh / 2, cy - 15, { width: bh, align: 'center', characterSpacing: 1, lineBreak: false });
  doc.restore();
}

function drawSwatch(doc, x, y, w, h, swatch) {
  doc.save();
  doc.roundedRect(x, y, w, h, 12).clip();
  if (HEX.test(swatch)) {
    doc.rect(x, y, w, h).fill(swatch);
  } else {
    // Multi-color: equal bands
    const band = w / RAINBOW.length;
    RAINBOW.forEach((col, i) => doc.rect(x + i * band, y, band + 0.5, h).fill(col));
  }
  doc.restore();
  doc.roundedRect(x, y, w, h, 12).lineWidth(2).stroke('#dcc1b9');
}

function drawMeta(doc, { name, colorName, swatch }) {
  if (!name && !colorName) return;
  const top = LABEL_H + GAP;
  // dotted rule along the top of the band
  doc.save();
  doc.moveTo(0, top + 4).lineTo(W, top + 4).lineWidth(8).dash(0.1, { space: 14 }).lineCap('round').stroke('#89726c');
  doc.restore();
  let y = top + 8 + 28;
  if (name) {
    doc.font('Helvetica-Bold').fontSize(36).fillColor('#1c1c18');
    doc.text(name, 24, y, { width: W - 48, align: 'center', height: 90, ellipsis: true });
    y = doc.y + 22;
  }
  if (colorName) {
    drawSwatch(doc, (W - 140) / 2, y, 140, 72, swatch || '#DCC1B9');
    doc.font('Helvetica-Bold').fontSize(21).fillColor('#55423d');
    doc.text(colorName, 24, y + 72 + 14, { width: W - 48, align: 'center', lineBreak: false });
  }
}

/** Write the label PDF for one product to an HTTP response. */
export function sendLabelPdf(res, { serial, url, name, colorName, swatch }) {
  const doc = new PDFDocument({ size: [W, PAGE_H], margin: 0, info: { Title: `Silk Mark ${serial}` } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="SilkMark-${serial.replace(/[^\w.-]+/g, '_')}.pdf"`);
  doc.pipe(res);
  doc.rect(0, 0, W, PAGE_H).fill('#ffffff');
  doc.image(template, 0, 0, { width: W, height: LABEL_H });
  drawQr(doc, url);
  drawSerial(doc, serial);
  drawMeta(doc, { name, colorName, swatch });
  doc.end();
}
