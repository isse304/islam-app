// Paste into n8n Workflow 1 → "Build Preview Email" (Code / JavaScript)
const data = $input.first().json;
const tafsir = data.tafsir_reflection;
const validation = data.validation;

const verseArabic = tafsir.verseText ? tafsir.verseText.arabic : '';
const verseTranslation = tafsir.verseText ? tafsir.verseText.translation : '';
const tafsirUrl = tafsir.tafsirUrl
  || ('https://nura-ai.app/tafsir/read/en-ibn-kathir/' + tafsir.surah + '/' + tafsir.verse);

const validationBadge = validation.passed
  ? '<span style="background:#4caf50;color:#fff;padding:4px 12px;border-radius:4px;font-size:13px;">VALIDATION PASSED</span>'
  : '<span style="background:#f44336;color:#fff;padding:4px 12px;border-radius:4px;font-size:13px;">VALIDATION FAILED — ' + (validation.issues || []).join(', ') + '</span>';

const verseBlock = verseArabic
  ? '<div style="background:#f9f6f1;padding:20px;border-radius:12px;margin:0 0 16px 0;text-align:center;">'
    + '<p style="font-family:Traditional Arabic,Scheherazade New,serif;font-size:26px;line-height:2;color:#2c2c2c;margin:0 0 12px 0;direction:rtl;">' + verseArabic + '</p>'
    + (verseTranslation ? '<p style="font-style:italic;color:#555;font-size:15px;line-height:1.6;margin:0;">"' + verseTranslation + '"</p>' : '')
    + '</div>'
  : '';

const html = '<div style="max-width:600px;margin:0 auto;font-family:Georgia,serif;color:#1a1a1a;padding:0;">'
  + '<div style="background:#1b5e20;padding:30px 20px;text-align:center;border-radius:12px 12px 0 0;">'
  + '<h1 style="color:#fff;font-size:22px;margin:0 0 4px 0;">Nura Reflections — PREVIEW</h1>'
  + '<p style="color:#c8e6c9;font-size:13px;margin:0;">Review and approve before sending to subscribers</p>'
  + '</div>'
  + '<div style="padding:20px;background:#fff3e0;border-left:4px solid #ff9800;">'
  + '<p style="margin:0 0 8px 0;font-weight:bold;color:#e65100;">Admin Review Required</p>'
  + '<p style="margin:0 0 8px 0;font-size:14px;">Validation: ' + validationBadge + '</p>'
  + '<p style="margin:0;font-size:14px;">Attempts: ' + validation.attempts + ' | Tafsir source: ' + (tafsir.usedScholarlySources ? 'Ibn Kathir' : 'General') + '</p>'
  + '</div>'
  + '<div style="padding:24px 20px;background:#fff;">'
  + '<h2 style="color:#1b5e20;font-size:20px;margin:0 0 4px 0;">' + tafsir.surahName + '</h2>'
  + '<p style="color:#888;font-size:14px;margin:0 0 16px 0;">Verse ' + tafsir.verse + '</p>'
  + verseBlock
  + '<div style="padding:16px 0;line-height:1.8;font-size:16px;color:#333;">'
  + tafsir.reflection.replace(/\n\n/g, '</p><p style="margin:0 0 12px 0;">').replace(/\n/g, '<br>')
  + '</div>'
  + '</div>'
  + '<div style="padding:20px;text-align:center;background:#f5f5f0;border-radius:0 0 12px 12px;">'
  + '<a href="' + tafsirUrl + '" style="display:inline-block;background:#1b5e20;color:#fff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;margin:0 8px 16px 8px;">Open this verse in Tafsir Explorer</a><br>'
  + '<a href="' + data.approveUrl + '" style="display:inline-block;background:#1b5e20;color:#fff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;margin:0 8px;">Approve & Send</a>'
  + '<a href="' + data.rejectUrl + '" style="display:inline-block;background:#c62828;color:#fff;padding:14px 32px;border-radius:8px;text-decoration:none;font-size:16px;font-weight:bold;margin:0 8px;">Reject</a>'
  + '<p style="color:#888;font-size:12px;margin:12px 0 0 0;">This will send to all active subscribers.</p>'
  + '</div>'
  + '</div>';

return [{
  json: {
    to: 'isse304@gmail.com',
    subject: '[REVIEW] Nura Reflections: ' + tafsir.surahName + ', Verse ' + tafsir.verse,
    html: html
  }
}];
