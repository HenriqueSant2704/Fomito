/* ==========================================================================
   FOMITO · O QUE O CLIENTE ESCREVEU PARA TIRAR (um arquivo só para o servidor e as telas)
   --------------------------------------------------------------------------
   Muita gente não toca no ingrediente para tirar: escreve na observação.
   Aqui a observação é lida e devolve os ingredientes do lanche que ele pediu para tirar:
     "sem cebola"                     → Cebola roxa
     "tira o tomate e a alface pfv"   → Tomate, Alface americana
     "sem cebola, carne bem passada"  → Cebola roxa (o resto não é ingrediente: para ali)
     "não tira a cebola" / "pouca cebola" / "cebola à parte" → nada
   Só vale quando TODAS as palavras do pedaço estão no nome do ingrediente
   ("carne bem passada" não tira "Carne bovina"). Na dúvida, não tira: o estoque baixa
   e a diferença de poucos gramas aparece na contagem.
   Usado na tela do produto (risca na hora) e no servidor (todo pedido, de qualquer lugar).
   ========================================================================== */
(function (raiz) {
  const normal = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  /* Palavras que querem dizer "tirar". "não quero", "não coloca"... juntas numa palavra só antes de ler. */
  const GATILHOS = /^(sem|tira|tirar|tire|tirem|retira|retirar|retire|nao_quero|nao_coloca|nao_colocar|nao_coloque|nao_por|nao_ponha|nao_vem|nao_precisa|nao_mande|nao_manda|nao_bota|nao_bote|nao_botar)$/;
  const DESLIGA = new Set(["nao", "n"]); // "não tira a cebola" = quer a cebola
  const VAZIAS = new Set(["o", "a", "os", "as", "de", "do", "da", "dos", "das", "com", "no", "na", "nos", "nas", "um", "uma", "uns", "umas", "e", "nem", "ou", "tb", "tbm", "tambem", "por", "favor", "pfv", "pf", "pfvr", "obrigado", "obrigada", "obg", "vlw", "valeu", "ai", "nada", "todo", "toda", "favo", "mesmo", "so", "apenas", "ja", "ta"]);

  /* "tomates" = "tomate", "pães" = "pae(s)" ~ "pao": compara sem o plural */
  const raizDa = (p) => p.replace(/(oes|aes)$/, "ao").replace(/([rlz])es$/, "$1").replace(/s$/, "");
  const igual = (a, b) => a === b || raizDa(a) === raizDa(b);

  /** Ingredientes (dos que o cliente pode tirar) que o texto pede para tirar */
  function tiradosDaObs(obs, ingredientes) {
    const lista = (ingredientes || []).map((nome) => ({ nome, palavras: normal(nome).split(/[^a-z0-9]+/).filter(Boolean) }));
    if (!obs || !lista.length) return [];
    const achados = new Set();
    /* Frase a frase: ponto, ponto e vírgula, quebra de linha e "mas" fecham o assunto */
    const frases = normal(obs).replace(/\bnao\s+(quero|coloca|colocar|coloque|por|ponha|vem|precisa|mande|manda|bota|bote|botar)\b/g, "nao_$1").split(/[.;!?\n]|\bmas\b|\bporem\b/);
    for (const frase of frases) {
      const palavras = frase.replace(/[,/]/g, " , ").split(/\s+/).map((w) => w.replace(/[^a-z0-9_,]/g, "")).filter(Boolean);
      for (let i = 0; i < palavras.length; i++) {
        if (!GATILHOS.test(palavras[i])) continue;
        if (DESLIGA.has(palavras[i - 1])) continue;
        /* Depois do gatilho: lista separada por vírgula, "e", "nem", "ou", até o próximo gatilho */
        const pedacos = [[]];
        let j = i + 1;
        for (; j < palavras.length && !GATILHOS.test(palavras[j]); j++) {
          const w = palavras[j];
          if (w === "," || w === "e" || w === "nem" || w === "ou") pedacos.push([]);
          else if (!VAZIAS.has(w)) pedacos[pedacos.length - 1].push(w.replace(/[^a-z0-9]/g, ""));
        }
        for (const pedaco of pedacos.map((p) => p.filter(Boolean))) {
          if (!pedaco.length) continue;
          const bate = lista.filter((ing) => pedaco.every((w) => ing.palavras.some((x) => igual(w, x))));
          if (!bate.length) break; // não é ingrediente: o assunto mudou ("carne bem passada")
          bate.forEach((ing) => achados.add(ing.nome));
        }
        i = j - 1;
      }
    }
    return lista.filter((ing) => achados.has(ing.nome)).map((ing) => ing.nome);
  }

  const api = { tiradosDaObs };
  if (typeof module === "object" && module.exports) module.exports = api;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.tiradosDaObs = tiradosDaObs; }
})(typeof window !== "undefined" ? window : globalThis);
