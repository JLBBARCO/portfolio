// /api/cron/update-site.js
//
// Cron da Vercel (configurado em vercel.json).
//
// Aquecemos os endpoints leve (perfil/tema) e completo uma vez por semana.
//
export default async function handler(req, res) {
  // A Vercel envia "Authorization: Bearer $CRON_SECRET" quando a variavel existe.
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: "Nao autorizado" });
  }

  const owner = process.env.GITHUB_USERNAME || "JLBBARCO";
  const host =
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    req.headers.host;
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(
    String(host || ""),
  );
  const protocol = isLocalHost ? "http" : "https";
  const base = `${protocol}://${host}`;
  const targets = [
    `${base}/api/profile-theme?owner=${encodeURIComponent(owner)}`,
    `${base}/api/site-data?owner=${encodeURIComponent(owner)}`,
  ];

  try {
    const started = Date.now();
    const results = await Promise.all(targets.map(async (target) => {
      const response = await fetch(target, {
        headers: { Accept: "application/json" },
      });
      const data = await response.json().catch(() => null);
      return { target, response, data };
    }));
    const [profileResult, siteResult] = results;
    const data = siteResult.data;

    return res.status(200).json({
      success: results.every(({ response, data: resultData }) => response.ok &&
        !(resultData && (resultData.__siteDataError || resultData.__profileThemeError))),
      targets,
      status: siteResult.response.status,
      durationMs: Date.now() - started,
      generatedAt: data?.generatedAt || null,
      repos: Array.isArray(data?.repos) ? data.repos.length : 0,
      projects: data?.projects?.count || 0,
      projectImages: Array.isArray(data?.projectImages)
        ? data.projectImages.length
        : 0,
      technologies: data?.technologies?.count || 0,
      themeComputed: Boolean(data?.theme?.computed),
      profileThemeComputed: Boolean(profileResult.data?.theme?.computed),
      partial: Boolean(data?.partial),
      warnings: data?.warnings || [],
      cache: siteResult.response.headers.get("x-vercel-cache") || null,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      targets,
      error: error?.message || "Erro inesperado ao aquecer o cache",
    });
  }
}
