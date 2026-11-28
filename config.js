const { settings, parseRules, parsePledge, getStatus, CONFIG } = require('./_lib');
module.exports = async (req, res) => {
  try {
    const S = await settings();
    res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
    res.json({ min: S.min, max: S.max, requirePhoto: CONFIG.REQUIRE_PHOTO, status: getStatus(S), qualify: S.qualify,
      hero: S.heroImage, rulesUrl: S.rulesUrl, kickoffAt: S.kickoffAt, contact: S.contact,
      rules: parseRules(S.rulesText), pledge: parsePledge(S.pledgeText) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Lỗi hệ thống' }); }
};
