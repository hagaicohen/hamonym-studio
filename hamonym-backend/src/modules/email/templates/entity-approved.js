const { wrapHtml } = require('./_layout');

module.exports = (data) => {
  const { entityName, dashboardUrl } = data;
  const publication = 'טיוטות הקמפיינים נשמרו. כדי לפרסם קמפיין יש להשלים את דרישות הפרסום ולבחור בפרסום מתוך הקמפיין.';

  const html = wrapHtml(`
    <h2 style="margin:0 0 12px;color:#0f172a;">הבקשה אושרה</h2>
    <p style="color:#475569;line-height:1.6;">
      החשבון של <strong>${entityName}</strong> אושר במערכת המונים ופעיל מעתה.
    </p>
    <p style="color:#475569;line-height:1.6;">${publication}</p>
    <p style="color:#475569;line-height:1.6;">
      אפשר להיכנס לאזור הניהול ולהתחיל לעבוד.
    </p>
    <a href="${dashboardUrl}" style="display:inline-block;margin-top:8px;padding:12px 24px;background:#583cd6;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;">
      לאזור הניהול
    </a>
  `);

  const text = `הבקשה אושרה — ${entityName}

החשבון של ${entityName} אושר במערכת המונים ופעיל מעתה.
${publication}
אפשר להיכנס לאזור הניהול ולהתחיל לעבוד:
${dashboardUrl}`;

  return { subject: `החשבון של ${entityName} אושר במערכת המונים`, html, text };
};
