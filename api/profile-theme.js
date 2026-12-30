import { computeThemeFromImageUrl } from "../lib/image-color.js";
import { storeRemoteImage } from "../lib/vercel-storage.js";

const WEEK_SECONDS = 604700;

export default async function handler(req, res) {
  const owner = req.query?.owner || process.env.GITHUB_USERNAME || "JLBBARCO";
  const rawToken = process.env.GITHUB_TOKEN || "";
  const token = /your_token_here/i.test(rawToken) ? "" : rawToken;
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "portfolio-profile-theme",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token
      ? { Authorization: `Bearer ${token}` }
      : {}),
  };

  try {
    const url = `https://api.github.com/users/${encodeURIComponent(owner)}`;
    let response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if ((response.status === 401 || response.status === 403) && token) {
      const publicHeaders = { ...headers };
      delete publicHeaders.Authorization;
      response = await fetch(url, {
        headers: publicHeaders,
        signal: AbortSignal.timeout(10000),
      });
    }
    if (!response.ok) {
      throw new Error(`GitHub API respondeu HTTP ${response.status}`);
    }
    const githubProfile = await response.json();
    const sourceAvatar = githubProfile.avatar_url || "";
    const sizedAvatar = sourceAvatar
      ? `${sourceAvatar}${sourceAvatar.includes("?") ? "&" : "?"}s=200`
      : "";
    const [theme, storedAvatar] = await Promise.all([
      computeThemeFromImageUrl(sizedAvatar),
      storeRemoteImage(sizedAvatar, `github/profile/${owner}-avatar`),
    ]);
    const profile = {
      login: githubProfile.login || owner,
      name: githubProfile.name || owner,
      bio: githubProfile.bio || "",
      location: githubProfile.location || "",
      htmlUrl: githubProfile.html_url || `https://github.com/${owner}`,
      avatarUrl: storedAvatar || sourceAvatar,
      followers: githubProfile.followers || 0,
      publicRepos: githubProfile.public_repos || 0,
    };

    res.setHeader(
      "Cache-Control",
      `public, s-maxage=${WEEK_SECONDS}, stale-while-revalidate=${WEEK_SECONDS}`,
    );
    res.setHeader("CDN-Cache-Control", `public, s-maxage=${WEEK_SECONDS}`);
    res.setHeader("X-Profile-Generated-At", new Date().toISOString());
    return res
      .status(200)
      .json({ profile, theme, generatedAt: new Date().toISOString() });
  } catch (error) {
    res.setHeader("Cache-Control", "public, s-maxage=60");
    return res.status(200).json({ __profileThemeError: true, error: error.message });
  }
}
