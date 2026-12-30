/**
 * SiteData - cliente enxuto do snapshot do site.
 *
 * Perfil/tema e conteudo do portfolio sao carregados por endpoints separados.
 * A resposta leve do perfil permite aplicar a cor antes dos dados dos projetos.
 *
 *   - cache em localStorage/sessionStorage;
 *   - limite/orcamento de requisicoes ou "modo lite";
 *   - circuit breaker / periodo de espera apos falhas;
 *   - qualquer chamada direta a api.github.com.
 *
 * O navegador faz duas requisicoes por carregamento de pagina e reaproveita as
 * Promises em memoria durante a sessao. Em hospedagem estatica
 * (Live Server, abrir o index.html direto) a rota /api nao existe e o cliente
 * cai para o arquivo src/json/site-snapshot.json.
 */
(function initSiteData(global) {
  "use strict";

  const DEFAULT_OWNER = "JLBBARCO";
  const DEFAULT_ENDPOINT = "/api/site-data";
  const STATIC_SNAPSHOT_PATHS = [
    "src/json/site-snapshot.json",
    "/src/json/site-snapshot.json",
    "site-snapshot.json",
  ];

  const EMPTY_SNAPSHOT = {
    schema: 0,
    owner: DEFAULT_OWNER,
    generatedAt: "",
    source: "empty",
    profile: null,
    theme: null,
    images: { images: {} },
    projects: { cards: [], count: 0, githubFetchStatus: { failed: true } },
    projectImages: [],
    technologies: { groups: [], count: 0 },
    siteRepo: null,
    repos: [],
    warnings: [],
  };

  function getBodyDataset() {
    return (document.body && document.body.dataset) || {};
  }

  function getOwner() {
    return getBodyDataset().githubOwner || DEFAULT_OWNER;
  }

  /**
   * Rota do snapshot. Pode ser trocada em index.html com
   * <body data-site-data-endpoint="...">. Use "off" (ou "") para nao chamar a
   * rota - util em hospedagem estatica/Live Server, onde /api nao existe e o
   * navegador registraria um 404 no console.
   */
  function getEndpoint() {
    const dataset = getBodyDataset();
    if (typeof dataset.siteDataEndpoint === "string") {
      const configured = dataset.siteDataEndpoint.trim();
      if (!configured || configured.toLowerCase() === "off") return "";
      return configured;
    }
    return DEFAULT_ENDPOINT;
  }

  function getProfileEndpoint() {
    const dataset = getBodyDataset();
    if (typeof dataset.siteDataEndpoint === "string" &&
        ["", "off"].includes(dataset.siteDataEndpoint.trim().toLowerCase())) return "";
    const configured = dataset.profileThemeEndpoint;
    if (typeof configured === "string") {
      const value = configured.trim();
      if (!value || value.toLowerCase() === "off") return "";
      return value;
    }
    return "/api/profile-theme";
  }

  function isValidSnapshot(data) {
    return Boolean(
      data &&
      typeof data === "object" &&
      !data.__siteDataError &&
      !data.__githubError &&
      data.projects &&
      Array.isArray(data.projects.cards),
    );
  }

  async function fetchJson(url) {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} em ${url}`);
    }
    return response.json();
  }

  async function loadFromApi() {
    const endpoint = getEndpoint();
    const url = `${endpoint}?owner=${encodeURIComponent(getOwner())}`;
    const data = await fetchJson(url);
    if (!isValidSnapshot(data)) {
      throw new Error(
        (data && (data.details || data.error)) ||
          "Resposta invalida de /api/site-data",
      );
    }
    data.source = "vercel";
    return data;
  }

  async function loadProfileFromApi() {
    const endpoint = getProfileEndpoint();
    if (!endpoint) throw new Error("Endpoint de perfil desativado");
    const data = await fetchJson(`${endpoint}?owner=${encodeURIComponent(getOwner())}`);
    if (!data || data.__profileThemeError || !data.profile) {
      throw new Error(data?.error || "Resposta invalida de /api/profile-theme");
    }
    return data;
  }

  async function loadFromStaticFile() {
    let lastError = null;
    for (const path of STATIC_SNAPSHOT_PATHS) {
      try {
        const data = await fetchJson(path);
        if (isValidSnapshot(data)) {
          data.source = "static";
          return data;
        }
        lastError = new Error(`Snapshot estatico invalido em ${path}`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("Snapshot estatico indisponivel");
  }

  /** Um snapshot so e util se trouxer projetos. */
  function hasContent(snapshot) {
    return Boolean(
      snapshot &&
      snapshot.projects &&
      Array.isArray(snapshot.projects.cards) &&
      snapshot.projects.cards.length,
    );
  }

  async function resolveSnapshot() {
    const isFileProtocol =
      global.location && global.location.protocol === "file:";

    let apiSnapshot = null;
    if (!isFileProtocol && getEndpoint()) {
      try {
        apiSnapshot = await loadFromApi();
      } catch (apiError) {
        console.info(
          `[site-data] /api/site-data indisponivel (${apiError.message}); usando o snapshot versionado.`,
        );
      }
    }

    if (hasContent(apiSnapshot)) return apiSnapshot;

    // A rota respondeu, mas sem conteudo (ex.: limite do GitHub atingido na
    // geracao): usa o snapshot versionado em src/json/site-snapshot.json.
    try {
      const staticSnapshot = await loadFromStaticFile();
      if (!apiSnapshot) return staticSnapshot;
      if (hasContent(staticSnapshot)) {
        staticSnapshot.source = "static-fallback";
        staticSnapshot.warnings = [
          ...(apiSnapshot.warnings || []),
          ...(staticSnapshot.warnings || []),
        ];
        if (!staticSnapshot.theme && apiSnapshot.theme) {
          staticSnapshot.theme = apiSnapshot.theme;
        }
        return staticSnapshot;
      }
      return apiSnapshot;
    } catch (staticError) {
      if (apiSnapshot) return apiSnapshot;
      throw staticError;
    }
  }

  let snapshotPromise = null;
  let profilePromise = null;

  function load() {
    if (snapshotPromise) return snapshotPromise;

    snapshotPromise = resolveSnapshot()
      .then((snapshot) => {
        if (Array.isArray(snapshot.warnings) && snapshot.warnings.length) {
          console.info("[site-data] avisos do servidor:", snapshot.warnings);
        }
        return snapshot;
      })
      .catch((error) => {
        console.warn(
          `[site-data] Nenhuma fonte de dados disponivel: ${error.message}`,
        );
        return { ...EMPTY_SNAPSHOT };
      });

    return snapshotPromise;
  }

  function loadProfile() {
    if (profilePromise) return profilePromise;
    const isFileProtocol = global.location && global.location.protocol === "file:";
    profilePromise = (isFileProtocol
      ? Promise.reject(new Error("API desativada em arquivo local"))
      : loadProfileFromApi()).catch(async (error) => {
      console.info(`[site-data] /api/profile-theme indisponivel (${error.message}); usando snapshot.`);
      const snapshot = await load();
      return { profile: snapshot.profile || null, theme: snapshot.theme || null };
    });
    return profilePromise;
  }

  // Dispara ambas as leituras ao carregar este modulo, sem esperar que os
  // componentes do perfil ou dos projetos solicitem os dados.
  loadProfile();
  load();

  const SiteData = {
    /** Promise (unica por carregamento) com o snapshot completo. */
    get: load,
    load,

    profile() {
      return loadProfile().then((data) => data.profile || null);
    },

    theme() {
      return loadProfile().then((data) => data.theme || null);
    },

    projects() {
      return load().then(
        (snapshot) =>
          snapshot.projects || {
            cards: [],
            count: 0,
            githubFetchStatus: { failed: true },
          },
      );
    },
    projectImages() {
      return load().then((snapshot) =>
        Array.isArray(snapshot.projectImages) ? snapshot.projectImages : [],
      );
    },

    technologies() {
      return load().then(
        (snapshot) => snapshot.technologies || { groups: [], count: 0 },
      );
    },

    images() {
      return Promise.all([load(), loadProfile()]).then(([snapshot, profileData]) => {
        const catalog = snapshot.images || { images: {} };
        const images = catalog.images || {};
        const profileImage = images.profilePicture || images.profile;
        if (profileImage && profileData.profile?.avatarUrl) {
          const source = { src: profileData.profile.avatarUrl, type: "image/png" };
          profileImage.sources = [...profileImage.sources.filter((item) =>
            !/avatars\.githubusercontent\.com|blob\.vercel-storage\.com/.test(item.src)), source];
          profileImage.fallback = source;
          profileImage.render = profileImage.sources.length > 1 ? "picture" : "img";
        }
        return images;
      });
    },

    image(id) {
      return SiteData.images().then((images) => images[id] || null);
    },

    siteRepo() {
      return load().then((snapshot) => snapshot.siteRepo || null);
    },

    repos() {
      return load().then((snapshot) =>
        Array.isArray(snapshot.repos) ? snapshot.repos : [],
      );
    },

    generatedAt() {
      return load().then((snapshot) => snapshot.generatedAt || "");
    },
  };

  global.SiteData = SiteData;
})(window);
