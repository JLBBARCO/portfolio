// /api/site-data.js
//
// Endpoint UNICO que o site consome. A Vercel monta aqui TODO o conteudo
// dinamico do portfolio em uma execucao:
//
//   - perfil do GitHub (nome, bio, avatar);
//   - imagens dos projetos salvas no Vercel Blob;
//   - cards de projetos prontos (tecnologias, datas, links, imagem resolvida);
//   - tecnologias agrupadas por stack;
//   - catalogo de imagens fixas (src/json/areas/images.json).
//
// Cache na CDN da Vercel:
//
//   Cache-Control: public, s-maxage=604700, stale-while-revalidate=604800
//
// Consequencia pratica:
//   - O cron semanal aquece a CDN e os Blobs antes dos visitantes.
//   - Todos os visitantes leem a resposta pronta da CDN: requisicoes ilimitadas
//     sem consumir o rate limit do GitHub e sem calculos no navegador.
//   - Se o GitHub falhar, `stale-while-revalidate` mantem a ultima versao boa
//     servindo por ate 7 dias.
import { buildSiteSnapshot } from "../lib/site-snapshot.js";
import { storeRemoteImage } from "../lib/vercel-storage.js";

// O TTL fica 100 segundos abaixo do intervalo semanal para o cron encontrar
// os caches expirados antes de gerar os novos snapshots.
const ONE_WEEK_SECONDS = 604700;

export default async function handler(req, res) {
  const owner = req.query?.owner || process.env.GITHUB_USERNAME || "JLBBARCO";
  const siteRepo = req.query?.siteRepo || "portfolio";

  try {
    const snapshot = await buildSiteSnapshot({
      owner,
      siteRepo,
      token: process.env.GITHUB_TOKEN,
    });

    // Persist the selected project previews so visitors load them from Vercel
    // Blob instead of GitHub raw or the screenshot provider.
    await Promise.all(
      (snapshot.projects?.cards || []).map(async (card) => {
        if (!card.image) return;
        const blobUrl = await storeRemoteImage(
          card.image,
          `github/projects/${owner}/${card.id || card.repoName || "project"}`,
        );
        if (blobUrl) {
          card.image = blobUrl;
          card.imageMobile = blobUrl;
        }
      }),
    );
    snapshot.projectImages = (snapshot.projects?.cards || []).map((card) => ({
      repoName: card.repoName || card.id,
      image: card.image || "",
      imageMobile: card.imageMobile || card.image || "",
      imageType: card.imageType || "",
      imageSource: card.imageSource || "",
    }));

    res.setHeader(
      "Cache-Control",
      `public, s-maxage=${ONE_WEEK_SECONDS}, stale-while-revalidate=${ONE_WEEK_SECONDS}`,
    );
    res.setHeader("CDN-Cache-Control", `public, s-maxage=${ONE_WEEK_SECONDS}`);
    res.setHeader("X-Snapshot-Generated-At", snapshot.generatedAt);

    return res.status(200).json(snapshot);
  } catch (error) {
    // Responde 200 com erro estruturado para o navegador nao registrar
    // requisicoes vermelhas no console; o front-end usa o snapshot estatico.
    res.setHeader("Cache-Control", "public, s-maxage=60");
    return res.status(200).json({
      __siteDataError: true,
      __githubError: true,
      status: error?.status || 500,
      error: "Failed to build site snapshot",
      details: error?.message || "Unexpected error",
      warnings: error?.warnings || [],
    });
  }
}
