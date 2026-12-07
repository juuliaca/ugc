/* =============================================================
   RASTREIO DE VISITAS, CLIQUES, VÍDEOS E MENSAGENS
   Carregado pelo index.html (site público). Registra os eventos
   que alimentam o painel administrativo (login/ e painel/), usando
   a chave pública (anon) do Supabase, com permissão só de GRAVAR
   (nunca ler, alterar ou apagar); veja a policy em setup.sql.

   Fala direto com a API REST do Supabase via fetch(), em vez de
   usar a biblioteca supabase-js: o "insert" da biblioteca pede a
   linha de volta por padrão, e isso esbarra numa regra do Postgres
   que exige permissão de LEITURA pra devolver a linha inserida
   (mesmo a gravação em si sendo permitida). Como o "anon" não tem
   permissão de leitura de propósito, a gravação era barrada. Pedir
   explicitamente "não devolva a linha" (Prefer: return=minimal)
   evita esse problema.
   ============================================================= */

(function () {
  const SUPABASE_URL = "https://kemurhnujsroigskydxj.supabase.co";
  const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtlbXVyaG51anNyb2lnc2t5ZHhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ5MTYwMzAsImV4cCI6MjEwMDQ5MjAzMH0.QsTaqo7NFFsrOxupNF_L1V3cBmSuZU92LzGy4KHSP3M";

  // Identifica o mesmo visitante entre visitas diferentes, guardando um
  // id aleatório no navegador dele. É esse id que vira "session_id" nos
  // eventos e é contado como "Visitantes únicos" no painel.
  const CHAVE_VISITANTE = "portfolio_visitor_id";

  function obterIdVisitante() {
    try {
      let id = localStorage.getItem(CHAVE_VISITANTE);
      if (!id) {
        id = window.crypto && window.crypto.randomUUID
          ? window.crypto.randomUUID()
          : "visitante-" + Date.now() + "-" + Math.random().toString(16).slice(2);
        localStorage.setItem(CHAVE_VISITANTE, id);
      }
      return id;
    } catch (erro) {
      // Se o navegador bloquear localStorage (modo privado, por exemplo),
      // segue sem quebrar a página, só sem lembrar o visitante depois.
      return "sem-id";
    }
  }

  // Envia um POST direto pra tabela indicada, sem pedir a linha de volta.
  // Nunca lança erro pra fora: se a gravação falhar por qualquer motivo,
  // a navegação do site continua normal, só fica um aviso no console.
  function gravar(tabela, linha) {
    fetch(SUPABASE_URL + "/rest/v1/" + tabela, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
      },
      body: JSON.stringify(linha),
    })
      .then(function (resposta) {
        if (!resposta.ok) {
          resposta.text().then(function (texto) {
            console.warn("Rastreio: falha ao gravar em " + tabela, resposta.status, texto);
          });
        }
      })
      .catch(function (erroDeRede) {
        console.warn("Rastreio: falha de rede ao gravar em " + tabela, erroDeRede);
      });
  }

  // Não conta as suas próprias visitas: o navegador onde você já entrou no
  // painel fica marcado ("portfolio_dono"), e testes no computador
  // (localhost) também ficam de fora. Mensagens do formulário continuam
  // sendo gravadas normalmente.
  function ehVisitaDaDona() {
    if (!/ugcjuuliaca\.com$/.test(window.location.hostname)) return true;
    try { return localStorage.getItem("portfolio_dono") === "1"; } catch (erro) { return false; }
  }

  function registrarEvento(tipo, nome, metadata) {
    if (ehVisitaDaDona()) return;
    gravar("portfolio_events", {
      event_type: tipo,
      event_name: nome || null,
      session_id: obterIdVisitante(),
      page_path: window.location.pathname,
      metadata: metadata || null,
    });
  }

  // Descobre de onde a pessoa veio, olhando (nesta ordem):
  // 1) o "?utm_source=" do link, quando você manda um link marcado;
  // 2) o navegador interno de apps (Instagram, Facebook, TikTok, LinkedIn),
  //    que se identifica mesmo quando não diz a página de origem;
  // 3) o site anterior (document.referrer), como Google ou WhatsApp Web.
  // Sem nada disso, a pessoa digitou o endereço, usou um link salvo ou
  // abriu de um app que esconde a origem (WhatsApp no celular, e-mail).
  const NOMES_ORIGEM = [
    [/instagram/, "Instagram"],
    [/facebook|fb\.|^fb$/, "Facebook"],
    [/tiktok|musical_ly|bytedance/, "TikTok"],
    [/linkedin|lnkd\.in/, "LinkedIn"],
    [/whatsapp|wa\.me/, "WhatsApp"],
    [/mail|outlook|e-mail|email/, "E-mail"],
    [/google/, "Google"],
    [/bing|yahoo|duckduckgo|ecosia/, "Outros buscadores"],
    [/youtube|youtu\.be/, "YouTube"],
    [/pinterest/, "Pinterest"],
    [/t\.co$|twitter|^x\.com/, "X (Twitter)"],
    [/linktr\.ee|beacons|bio\.link/, "Link na bio"],
    [/ugc\.com|creators|influency|squid|brandlovers|airfluencers/, "Plataformas de UGC"],
  ];

  function nomearOrigem(texto) {
    const t = (texto || "").toLowerCase();
    for (let i = 0; i < NOMES_ORIGEM.length; i++) {
      if (NOMES_ORIGEM[i][0].test(t)) return NOMES_ORIGEM[i][1];
    }
    return null;
  }

  function descobrirOrigem() {
    const dados = {};
    try {
      const parametros = new URLSearchParams(window.location.search);
      ["utm_source", "utm_medium", "utm_campaign"].forEach(function (chave) {
        const valor = parametros.get(chave);
        if (valor) dados[chave] = valor.slice(0, 80);
      });

      let siteAnterior = "";
      if (document.referrer) {
        siteAnterior = new URL(document.referrer).hostname.replace(/^www\./, "");
        if (siteAnterior === window.location.hostname.replace(/^www\./, "")) siteAnterior = "";
      }
      if (siteAnterior) dados.referrer = siteAnterior;

      const navegador = navigator.userAgent || "";
      let appInterno = null;
      if (/Instagram/i.test(navegador)) appInterno = "Instagram";
      else if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(navegador)) appInterno = "Facebook";
      else if (/musical_ly|BytedanceWebview|TikTok/i.test(navegador)) appInterno = "TikTok";
      else if (/LinkedInApp/i.test(navegador)) appInterno = "LinkedIn";
      if (appInterno) dados.app = appInterno;

      dados.dispositivo = /Mobi|Android|iPhone|iPad/i.test(navegador) ? "Celular" : "Computador";

      dados.origem =
        (dados.utm_source && (nomearOrigem(dados.utm_source) || dados.utm_source)) ||
        appInterno ||
        (siteAnterior && (nomearOrigem(siteAnterior) || "Outro site: " + siteAnterior)) ||
        "Direto";
    } catch (erro) {
      dados.origem = dados.origem || "Direto";
    }
    return dados;
  }

  window.Rastreio = {
    // Chamado uma vez ao carregar a página. Guarda junto a origem da visita.
    registrarVisita: function () {
      registrarEvento("page_view", window.location.pathname, descobrirOrigem());
    },

    // Chamado nos cliques de botões/links que valem a pena acompanhar.
    // Use nomes começando com "contact_" para os que levam a pessoa a
    // tentar falar com você (WhatsApp, e-mail, Instagram, formulário):
    // esses entram na contagem de "Clicaram para entrar em contato".
    registrarClique: function (nome, metadata) {
      registrarEvento("button_click", nome, metadata || null);
    },

    // Chamado quando alguém decide assistir um vídeo com som de verdade
    // (não a prévia muda do hover). "idVideo" é o id do vídeo no YouTube.
    registrarVideo: function (idVideo, metadata) {
      registrarEvento("video_view", idVideo, metadata || null);
    },

    // Grava uma mensagem recebida (formulário de contato) em
    // portfolio_leads.
    registrarLead: function (dados) {
      gravar("portfolio_leads", dados);
    },
  };

  window.Rastreio.registrarVisita();
})();
