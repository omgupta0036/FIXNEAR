const PDFDocument = require('pdfkit');
const path = require('path');

const regularFont = path.join(__dirname, '../../node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff');
const boldFont = path.join(__dirname, '../../node_modules/@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff');
const rupeeFont = path.join(__dirname, '../../node_modules/@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff');

const rupees = (paise) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (value) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(value));

const drawRupeeAmount = (doc, paise, x, y, width, fontSize, align = 'left') => {
  const value = rupees(Math.abs(paise));
  const prefix = paise < 0 ? '−' : '';
  doc.font('FixNear-Regular').fontSize(fontSize);
  const valueWidth = doc.widthOfString(`${prefix}${value}`);
  const symbolWidth = fontSize * 0.7;
  const gap = fontSize * 0.15;
  const startX = align === 'right' ? x + width - valueWidth - symbolWidth - gap : x;
  doc.font('FixNear-Rupee').fontSize(fontSize).text('₹', startX, y, { lineBreak: false });
  doc.font('FixNear-Regular').fontSize(fontSize).text(`${prefix}${value}`, startX + symbolWidth + gap, y, { lineBreak: false });
};

const generateInvoicePdf = (invoice) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margin: 48, compress: false, info: { Title: `FixNear invoice ${invoice.invoiceNumber}`, Author: 'FixNear', Subject: `${invoice.snapshot.service.name} · ${rupees(invoice.totalAmountPaise)} · ${invoice.paymentMethod} paid` } });
  doc.registerFont('FixNear-Regular', regularFont);
  doc.registerFont('FixNear-Bold', boldFont);
  doc.registerFont('FixNear-Rupee', rupeeFont);
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  doc.on('error', reject);
  doc.on('end', () => resolve(Buffer.concat(chunks)));

  const left = 48;
  const right = 547;
  doc.fillColor('#f97316').font('FixNear-Bold').fontSize(22).text('FixNear', left, 46);
  doc.fillColor('#0f172a').fontSize(19).text('PAYMENT RECEIPT', left, 88);
  doc.fillColor('#475569').font('FixNear-Regular').fontSize(10)
    .text(`Invoice number: ${invoice.invoiceNumber}`, left, 120)
    .text(`Issue date: ${date(invoice.issuedAt)}`, left, 136);
  doc.moveTo(left, 158).lineTo(right, 158).strokeColor('#fed7aa').lineWidth(1).stroke();

  const partyY = 178;
  doc.fillColor('#f97316').font('FixNear-Bold').fontSize(10).text('CUSTOMER', left, partyY);
  doc.fillColor('#0f172a').fontSize(11).text(invoice.snapshot.customer.name, left, partyY + 18, { width: 230 });
  doc.fillColor('#475569').font('FixNear-Regular').fontSize(9);
  if (invoice.snapshot.customer.email) doc.text(invoice.snapshot.customer.email, left, partyY + 36, { width: 230 });
  if (invoice.snapshot.customer.phone) doc.text(`+91 ${invoice.snapshot.customer.phone}`, left, partyY + 50, { width: 230 });
  if (invoice.snapshot.serviceAddress) doc.text(invoice.snapshot.serviceAddress, left, partyY + 66, { width: 230 });

  doc.fillColor('#f97316').font('FixNear-Bold').fontSize(10).text('SERVICE PROVIDER', 315, partyY);
  doc.fillColor('#0f172a').fontSize(11).text(invoice.snapshot.provider.name, 315, partyY + 18, { width: 230 });
  doc.fillColor('#475569').font('FixNear-Regular').fontSize(9);
  if (invoice.snapshot.provider.email) doc.text(invoice.snapshot.provider.email, 315, partyY + 36, { width: 230 });
  if (invoice.snapshot.provider.phone) doc.text(`+91 ${invoice.snapshot.provider.phone}`, 315, partyY + 50, { width: 230 });
  if (invoice.snapshot.provider.serviceArea) doc.text(invoice.snapshot.provider.serviceArea, 315, partyY + 66, { width: 230 });

  const serviceY = 292;
  doc.moveTo(left, serviceY - 12).lineTo(right, serviceY - 12).strokeColor('#e2e8f0').stroke();
  doc.fillColor('#0f172a').font('FixNear-Bold').fontSize(12).text(invoice.snapshot.service.name, left, serviceY, { width: 320 });
  doc.fillColor('#64748b').font('FixNear-Regular').fontSize(9).text(`${invoice.snapshot.service.category.replaceAll('_', ' ')} · Booking ${invoice.bookingId}`, left, serviceY + 19, { width: 480 });
  if (invoice.snapshot.service.description) doc.text(invoice.snapshot.service.description, left, serviceY + 35, { width: 490 });

  const tableTop = 365;
  doc.roundedRect(left, tableTop, right - left, 26, 5).fill('#fff7ed');
  doc.fillColor('#7c2d12').font('Helvetica-Bold').fontSize(9).text('PRICE BREAKDOWN', left + 10, tableTop + 8);
  const rows = [
    ['Labour charges', invoice.snapshot.priceBreakdown.laborPaise],
    ['Materials', invoice.snapshot.priceBreakdown.materialPaise],
    ...(invoice.snapshot.priceBreakdown.additionalPaise > 0 ? [[`Additional charges${invoice.snapshot.priceBreakdown.additionalDescription ? ` — ${invoice.snapshot.priceBreakdown.additionalDescription}` : ''}`, invoice.snapshot.priceBreakdown.additionalPaise]] : []),
    ...(invoice.snapshot.priceBreakdown.discountPaise > 0 ? [['Discount', -invoice.snapshot.priceBreakdown.discountPaise]] : [])
  ];
  let rowY = tableTop + 43;
  for (const [label, value] of rows) {
    doc.fillColor('#334155').font('FixNear-Regular').fontSize(10).text(label, left + 10, rowY, { width: 350 });
    drawRupeeAmount(doc, value, 430, rowY, 105, 10, 'right');
    rowY += 24;
  }
  doc.moveTo(left + 10, rowY + 1).lineTo(right - 10, rowY + 1).strokeColor('#e2e8f0').stroke();
  rowY += 15;
  doc.fillColor('#0f172a').font('FixNear-Bold').fontSize(12).text('Total paid', left + 10, rowY);
  doc.fillColor('#c2410c').fontSize(14);
  drawRupeeAmount(doc, invoice.totalAmountPaise, 405, rowY - 2, 130, 14, 'right');

  rowY += 39;
  doc.fillColor('#475569').font('FixNear-Regular').fontSize(10)
    .text(`Payment method: ${invoice.paymentMethod.toUpperCase()}`, left + 10, rowY)
    .text('Payment status: PAID', 315, rowY);
  doc.fillColor('#64748b').fontSize(8).text(`Accepted final price · proposal ${invoice.snapshot.priceBreakdown.proposalVersion}`, left + 10, rowY + 20);

  const footerY = 742;
  doc.moveTo(left, footerY - 10).lineTo(right, footerY - 10).strokeColor('#e2e8f0').stroke();
  doc.fillColor('#64748b').font('FixNear-Regular').fontSize(8).text('This is a payment receipt. It is not a GST tax invoice. No tax has been added.', left, footerY, { width: 500, align: 'center' });
  doc.text('Generated electronically by FixNear from the recorded booking and payment details.', left, footerY + 14, { width: 500, align: 'center' });
  doc.end();
});

module.exports = { generateInvoicePdf };
