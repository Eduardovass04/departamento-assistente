// Agente de IA simulado. Responde de três formas, nesta ordem:
//  1) com DADOS do cadastro (férias, custo, quem trabalha onde), quando recebe o contexto;
//  2) com o PROCEDIMENTO mais adequado, citando a fonte;
//  3) pedindo confirmação ou orientando o contador, quando não tem certeza (nunca inventa).
// Funciona offline. Pode ser trocado por uma API de IA mantendo a assinatura de responder().

import { statusFerias, proximoPrazo, OBRIGACOES } from './prazos.js';
import { emQuadro, resumoFolha, custoDoColaborador } from './cadastro.js';

export function normalizar(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const dataBR = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const diaHoje = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

// Palavras curtas (vt, vr, 13) só valem como palavra inteira; as demais aceitam variações (atestado/atestados).
function contem(qNorm, termo) {
  if (!termo) return false;
  return termo.length <= 3 ? ` ${qNorm} `.includes(` ${termo} `) : qNorm.includes(termo);
}

/* ---------- Procedimentos ---------- */
// palavras = termos fortes; palavrasFracas = termos genéricos que sozinhos não bastam.
export function avaliar(qNorm, proc) {
  let pontos = 0;
  let forte = false;
  for (const palavra of proc.palavras) {
    const p = normalizar(palavra);
    if (contem(qNorm, p)) { pontos += p.includes(' ') ? 3 : 2; forte = true; }
  }
  if (contem(qNorm, normalizar(proc.id))) { pontos += 2; forte = true; }
  for (const palavra of proc.palavrasFracas ?? []) {
    if (contem(qNorm, normalizar(palavra))) pontos += 1;
  }
  return { pontos, forte };
}

export const pontuar = (qNorm, proc) => avaliar(qNorm, proc).pontos;

const OBRIGACAO_DO_PROCEDIMENTO = { fgts: 'fgts', esocial: 'esocial', folha: 'folha' };

function linhaDeVencimento(proc, hoje) {
  const idOb = OBRIGACAO_DO_PROCEDIMENTO[proc.id];
  const ob = OBRIGACOES.find((o) => o.id === idOb);
  if (!ob) return null;
  const p = proximoPrazo(hoje, ob);
  const quando = p.dias === 0 ? 'é hoje' : p.dias === 1 ? 'em 1 dia' : `em ${p.dias} dias`;
  return `Próximo vencimento: ${dataBR(p.data)} (${quando}).`;
}

/* ---------- Dados do cadastro ---------- */
const IGNORADAS_NO_NOME = new Set(['das', 'dos', 'de', 'da', 'do']);

export function localizarColaborador(qNorm, lista) {
  const palavras = new Set(qNorm.split(' '));
  const achados = lista
    .map((c) => {
      const tokens = normalizar(c.nome).split(' ').filter((t) => t.length >= 3 && !IGNORADAS_NO_NOME.has(t));
      return { c, n: tokens.filter((t) => palavras.has(t)).length };
    })
    .filter((x) => x.n > 0);
  if (!achados.length) return { encontrado: false };
  const max = Math.max(...achados.map((x) => x.n));
  const topo = achados.filter((x) => x.n === max).map((x) => x.c);
  return topo.length === 1 ? { encontrado: true, colaborador: topo[0] } : { encontrado: true, ambiguos: topo };
}

const resposta = (texto, extra = {}) => ({ encontrado: true, tipo: 'dados', texto, fonte: 'Cadastro de colaboradores', aba: 'colaboradores', ...extra });
const descricao = (c) => `${c.nome} (${c.cargo}, ${c.cidade})`;

function textoFerias(c, hoje) {
  const s = statusFerias(c, hoje);
  const aviso = c.situacao === 'desligado' ? ' Atenção: consta como desligado no cadastro.' : '';
  if (s.status === 'em_aquisicao') {
    return `${c.nome} ainda está no período aquisitivo. O direito às férias será adquirido em ${dataBR(s.fimAquisitivo)} e o limite para concedê-las será ${dataBR(s.limite)}.${aviso}`;
  }
  if (s.status === 'vencida') {
    return `Atenção: o prazo para conceder as férias de ${c.nome} venceu em ${dataBR(s.limite)}. Férias concedidas fora do prazo podem ser pagas em dobro.${aviso}`;
  }
  const alerta = s.status === 'ok' ? '' : ' Atenção: o prazo está próximo.';
  return `${c.nome} já tem direito a férias. O limite para concedê-las é ${dataBR(s.limite)} (faltam ${s.dias} dias).${alerta}${aviso}`;
}

function fichaResumida(c) {
  const [ano, mes, dia] = c.admissao.split('-');
  return `${c.nome} é ${c.cargo}, lotado(a) em ${c.cidade}, admitido(a) em ${dia}/${mes}/${ano}. Situação: ${c.situacao}.`;
}

// True quando a pergunta tem termo forte de algum procedimento (assim o nome citado não "rouba" a resposta).
let PROCS_PARA_TEMAS = [];
function contemTemaDeProcedimento(qNorm) {
  return PROCS_PARA_TEMAS.some((proc) => avaliar(qNorm, proc).forte);
}

function filtrosDaLista(qNorm, lista) {
  const cidades = [...new Set(lista.map((c) => normalizar(c.cidade.replace(/\(.*?\)/g, ''))))].filter(Boolean);
  const cidade = cidades.find((c) => contem(qNorm, c));
  const cargos = [...new Set(lista.map((c) => normalizar(c.cargo).split(' ')[0]))].filter((c) => c.length >= 4);
  const cargo = cargos.find((c) => qNorm.includes(c));
  return { cidade, cargo };
}

function responderComDados(qNorm, ctx) {
  const { colaboradores = [], hoje = diaHoje() } = ctx;
  if (!colaboradores.length) return null;
  const palavras = new Set(qNorm.split(' '));

  // Privacidade: o assistente nunca informa CPF.
  if (palavras.has('cpf')) {
    return resposta('Por segurança (LGPD), o assistente não informa CPF. Consulte o cadastro de colaboradores, onde o CPF aparece mascarado e só é exibido por inteiro na edição.');
  }

  const busca = localizarColaborador(qNorm, colaboradores);
  const intencaoFerias = palavras.has('ferias');
  const querDataFerias = /\b(quando|vence|vencem|vencimento|limite|direito|situacao|pode tirar|ja tem|atrasad\w*|vencid\w*)\b/.test(qNorm);
  const querCusto = /\b(custa|custo|gasto|gasta)\b/.test(qNorm);

  if (busca.encontrado && busca.ambiguos) {
    return resposta(`Encontrei mais de um colaborador com esse nome. Informe o nome completo para eu consultar:`, { linhas: busca.ambiguos.map(descricao) });
  }

  if (busca.encontrado) {
    const c = busca.colaborador;
    if (intencaoFerias && querDataFerias) return resposta(textoFerias(c, hoje), { aba: 'prazos', fonte: 'Prazos e férias' });
    if (querCusto) {
      const r = custoDoColaborador(c);
      return resposta(
        `O custo mensal de ${c.nome} para a empresa é ${brl(r.totalMensal)} (${r.percentualSobreSalario.toLocaleString('pt-BR')}% acima do salário), ou ${brl(r.totalAnual)} por ano. Inclui encargos, provisões de 13º e férias e benefícios.`,
        { aba: 'simulador', fonte: 'Custo de contratação' }
      );
    }
    if (/\b(qual o cargo|qual a funcao|onde trabalha|em que cidade|quando foi admitido|quando entrou|data de admissao|situacao)\b/.test(qNorm)) {
      return resposta(fichaResumida(c));
    }
    // Só o nome (ou uma pergunta que não pede férias nem custo): mostra a ficha resumida, sem CPF.
    // Perguntas de procedimento que citam o nome (ex.: "como dar férias para Carlos") seguem para o passo a passo.
    if (!intencaoFerias && !contemTemaDeProcedimento(qNorm)) return resposta(fichaResumida(c));
  }

  // Perguntas sobre o grupo
  if (intencaoFerias && /\b(quem|quais|alguem|algum|vencid\w*|atrasad\w*|risco|vencendo)\b/.test(qNorm)) {
    const risco = emQuadro(colaboradores)
      .map((c) => ({ c, s: statusFerias(c, hoje) }))
      .filter((x) => ['atencao', 'urgente', 'vencida'].includes(x.s.status));
    if (!risco.length) return resposta('Nenhum colaborador está com as férias perto do limite no momento.', { aba: 'prazos', fonte: 'Prazos e férias' });
    return resposta('Estes colaboradores estão com as férias perto do limite ou vencidas:', {
      linhas: risco.map((x) => `${x.c.nome}: limite em ${dataBR(x.s.limite)}`), aba: 'prazos', fonte: 'Prazos e férias',
    });
  }

  if (/\b(folha|pessoal|equipe)\b/.test(qNorm) && /\b(custa|custo|total|gasto)\b/.test(qNorm)) {
    const r = resumoFolha(colaboradores);
    return resposta(`O custo mensal da folha dos ${r.ativos} colaboradores ativos é ${brl(r.totalMensal)}, ou ${brl(r.totalAnual)} por ano.`, {
      linhas: r.porCidade.map((c) => `${c.cidade}: ${c.quantidade} colaborador(es), ${brl(c.totalMensal)} por mês`),
    });
  }

  const querLista = /\b(quem|quais|quantos|quantas|liste|lista|mostre)\b/.test(qNorm)
    && /\b(colaboradores|funcionarios|equipe|trabalham|trabalha|temos|tem)\b/.test(qNorm);
  if (querLista) {
    const { cidade, cargo } = filtrosDaLista(qNorm, colaboradores);
    const base = emQuadro(colaboradores).filter((c) =>
      (!cidade || normalizar(c.cidade.replace(/\(.*?\)/g, '')) === cidade) && (!cargo || normalizar(c.cargo).startsWith(cargo)));
    if (!base.length) return resposta('Não encontrei colaboradores com esse filtro no cadastro.');
    const texto = /\b(quantos|quantas)\b/.test(qNorm)
      ? `Há ${base.length} colaborador(es) no quadro com esse filtro.`
      : `Encontrei ${base.length} colaborador(es):`;
    return resposta(texto, { linhas: base.slice(0, 10).map(descricao) });
  }
  return null;
}

/* ---------- Resposta principal ---------- */
export function responder(pergunta, procedimentos, contexto = null) {
  const q = normalizar(pergunta);
  if (!q) {
    return { encontrado: false, texto: 'Digite sua dúvida sobre admissão, férias, folha, rescisão, eSocial, FGTS, atestados, benefícios ou 13º salário.' };
  }

  PROCS_PARA_TEMAS = procedimentos;
  if (contexto) {
    const dados = responderComDados(q, contexto);
    if (dados) return dados;
  }

  let melhor = null;
  let melhorPontos = 0;
  let melhorForte = false;
  let fraco = null;
  let fracoPontos = 0;
  for (const proc of procedimentos) {
    const { pontos, forte } = avaliar(q, proc);
    if (forte && pontos > melhorPontos) { melhor = proc; melhorPontos = pontos; melhorForte = true; }
    if (!forte && pontos > fracoPontos) { fraco = proc; fracoPontos = pontos; }
  }

  if (melhor && melhorForte) {
    const extra = contexto ? linhaDeVencimento(melhor, contexto.hoje ?? diaHoje()) : null;
    return {
      encontrado: true,
      procedimento: melhor,
      pontos: melhorPontos,
      texto: melhor.resumo,
      passos: melhor.passos,
      extra,
      fonte: `Procedimento: ${melhor.titulo}`,
    };
  }

  if (fraco) {
    return {
      encontrado: false,
      incerto: true,
      sugestao: fraco,
      texto: `Não tenho certeza do que você quer saber. Você quis dizer "${fraco.titulo}"? Reescreva a pergunta com mais detalhes ou abra o procedimento sugerido.`,
    };
  }

  return {
    encontrado: false,
    texto: 'Não encontrei um procedimento cadastrado sobre isso. Consulte o contador ou o responsável pelo DP e, se for uma rotina nova, cadastre o procedimento.',
  };
}
