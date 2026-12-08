// Paste into n8n Workflow 2 → "Build Email (JavaScript)"
const webhookData = $('Webhook').first().json;
const tafsir = webhookData.body || webhookData;
const usersData = $input.first().json;

const verseArabic = tafsir.verseText ? tafsir.verseText.arabic : '';
const verseTranslation = tafsir.verseText ? tafsir.verseText.translation : '';
const tafsirUrl = tafsir.tafsirUrl
  || ('https://nura-ai.app/tafsir/read/en-ibn-kathir/' + tafsir.surah + '/' + tafsir.verse);

const verseBlock = verseArabic || verseTranslation
  ? '<div style="background:#f9f6f1;padding:20px;border-radius:12px;margin:20px 0;text-align:center;">'
    + (verseArabic ? '<p style="font-family:Traditional Arabic,Scheherazade New,serif;font-size:26px;line-height:2;color:#2c2c2c;margin:0 0 12px 0;direction:rtl;">' + verseArabic + '</p>' : '')
    + (verseTranslation ? '<p style="font-style:italic;color:#555;font-size:15px;line-height:1.6;margin:0;">"' + verseTranslation + '"</p>' : '')
    + '</div>'
  : '';

const reflectionHtml = (tafsir.reflection || '')
  .replace(/\n\n/g, '</p><p style="margin:0 0 12px 0;line-height:1.8;">')
  .replace(/\n/g, '<br>');

const userList = usersData.users
  ? usersData.users
  : (usersData.emails || []).map(email => ({ email, unsubscribeUrl: '' }));

return userList.map(user => {
  const unsubLink = user.unsubscribeUrl
    ? '<a href="' + user.unsubscribeUrl + '" style="color:#888;">Unsubscribe</a>'
    : '';

  const html = '<div style="max-width:600px;margin:0 auto;font-family:Georgia,Times New Roman,serif;color:#1a1a1a;padding:0;">'
    + '<div style="background:#1b5e20;padding:30px 20px;text-align:center;border-radius:12px 12px 0 0;">'
    + '<h1 style="color:#ffffff;font-size:26px;margin:0 0 4px 0;font-weight:600;">Nura Reflections</h1>'
    + '<p style="color:#c8e6c9;font-size:14px;margin:0;">Your Weekly Tafsir Insight</p></div>'
    + '<div style="padding:24px 20px;background:#ffffff;">'
    + '<h2 style="color:#1b5e20;font-size:20px;margin:0 0 4px 0;">' + tafsir.surahName + '</h2>'
    + '<p style="color:#888;font-size:14px;margin:0 0 16px 0;">Verse ' + tafsir.verse + '</p>'
    + verseBlock
    + '<div style="padding:16px 0;line-height:1.8;font-size:16px;color:#333;"><p style="margin:0 0 12px 0;line-height:1.8;">' + reflectionHtml + '</p></div>'
    + (tafsir.usedScholarlySources ? '<p style="color:#999;font-size:12px;margin:16px 0 0 0;padding-top:12px;border-top:1px solid #eee;">Source: Tafsir Ibn Kathir via Nura AI</p>' : '')
    + '</div>'
    + '<div style="background:#f5f5f0;padding:20px;text-align:center;border-radius:0 0 12px 12px;">'
    + '<a href="' + tafsirUrl + '" style="display:inline-block;background:#1b5e20;color:#ffffff;padding:12px 28px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Open this verse in Tafsir Explorer</a>'
    + '<p style="color:#888;font-size:12px;margin:12px 0 0 0;">You\'re receiving this because you signed up for Nura AI.<br>' + unsubLink + '</p>'
    + '</div></div>';

  return {
    json: {
      to: user.email,
      subject: 'Nura Reflections: ' + tafsir.surahName + ', Verse ' + tafsir.verse,
      html: html
    }
  };
});
