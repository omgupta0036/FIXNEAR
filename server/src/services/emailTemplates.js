const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

const layout = (heading, content, footer = 'This is an automated FixNear email.') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f7f5;font-family:Arial,Helvetica,sans-serif;color:#252b33">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7f5;padding:24px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e6e8ec;border-radius:14px;overflow:hidden">
      <tr><td style="padding:22px 28px;border-bottom:1px solid #e6e8ec"><strong style="font-size:23px;color:#269b16">FixNear</strong><div style="margin-top:4px;color:#667085;font-size:13px">The Right Help. Right Nearby. Right Now.</div></td></tr>
      <tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(heading)}</h1>${content}</td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid #e6e8ec;color:#667085;font-size:12px">${escapeHtml(footer)}</td></tr>
    </table>
  </td></tr></table>
</body></html>`;

const otpEmail = ({ otp, expiresMinutes = 10 }) => ({
  subject: 'Your FixNear verification code',
  text: `Your FixNear email verification code is ${otp}. It expires in ${expiresMinutes} minutes. Do not share this code with anyone. If you did not request this, ignore this message.`,
  html: layout('Verify your email', `<p style="margin:0 0 16px;line-height:1.6">Use this code to verify your FixNear account:</p><div style="padding:16px;text-align:center;background:#f5f7f5;border-radius:10px;color:#0754a5;font-size:30px;font-weight:700;letter-spacing:7px">${escapeHtml(otp)}</div><p style="margin:18px 0 0;line-height:1.6">This code expires in ${escapeHtml(expiresMinutes)} minutes. For your security, never share it with anyone.</p>`, 'This is an automated FixNear email. Never share your verification code with anyone.')
});

const bookingEmail = ({ title, message, bookingId, service, scheduledDate, timeSlot, amountPaise }) => {
  const fields = [
    ['Booking reference', bookingId],
    ['Service', service],
    ...(scheduledDate ? [['Date', scheduledDate]] : []),
    ...(timeSlot ? [['Time window', timeSlot]] : []),
    ...(Number.isSafeInteger(amountPaise) && amountPaise >= 0
      ? [['Amount', new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amountPaise / 100)]]
      : [])
  ];
  const rows = fields.map(([label, value]) => `<tr><td style="padding:9px 0;color:#667085;border-bottom:1px solid #e6e8ec">${escapeHtml(label)}</td><td style="padding:9px 0;text-align:right;border-bottom:1px solid #e6e8ec">${escapeHtml(value)}</td></tr>`).join('');
  return {
    subject: `FixNear — ${title}`,
    text: `${title}\n\n${message}\n\n${fields.map(([label, value]) => `${label}: ${value}`).join('\n')}`,
    html: layout(title, `<p style="margin:0 0 18px;line-height:1.6">${escapeHtml(message)}</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>`, 'This is an automated FixNear booking update.')
  };
};

module.exports = { otpEmail, bookingEmail, escapeHtml };
