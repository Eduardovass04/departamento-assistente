import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responder, localizarColaborador, normalizar } from '../public/js/chat.js';
import { PROCEDIMENTOS, COLABORADORES } from '../public/js/dados.js';

const hoje = new Date(2026, 9, 29); // 29/10/2026
const rafael = {
  id: 5, nome: 'Rafael Mendes Carvalho', cpf: '24681357928', cargo: 'Motorista', cidade: 'Bom Jesus (PI)',
  admissao: '2026-11-03', salario: 2400, valeTransporte: 220, valeRefeicao: 400, planoSaude: 0,
  situacao: 'ativo', feriasPendentesDesde: null,
};
const colaboradores = [...COLABORADORES.map((c) => ({ ...c })), rafael];
const ctx = { colaboradores, hoje };
const perguntar = (q, c = ctx) => responder(q, PROCEDIMENTOS, c);
const texto = (r) => [r.texto, ...(r.linhas ?? [])].join(' | ');

/* ----- Dados do cadastro ----- */
test('férias de quem está no período aquisitivo', () => {
  const r = perguntar('Quando vencem as férias do Rafael?');
  assert.equal(r.tipo, 'dados');
  assert.match(r.texto, /período aquisitivo/);
  assert.match(r.texto, /03\/11\/2027/); // direito adquirido
  assert.match(r.texto, /03\/11\/2028/); // limite
  assert.equal(r.aba, 'prazos');
});

test('férias de quem já tem direito mostram o limite e os dias que faltam', () => {
  const r = perguntar('Qual o limite das férias do Carlos?');
  assert.match(r.texto, /10\/03\/2027/);
  assert.match(r.texto, /faltam 132 dias/);
});

test('o nome do colaborador é reconhecido sem acento e em qualquer posição', () => {
  assert.match(perguntar('quando vencem as ferias da MARIA?').texto, /Maria das Graças Lima/);
  assert.match(perguntar('Quando vencem as férias de Ribeiro?').texto, /José Ribeiro Neto/);
});

test('custo do colaborador bate com o simulador (R$ 4.368,94)', () => {
  const r = perguntar('Quanto custa o Rafael para a empresa?');
  assert.equal(r.tipo, 'dados');
  assert.match(r.texto, /R\$ 4\.368,94/);
  assert.match(r.texto, /R\$ 52\.427,28/); // por ano
  assert.equal(r.aba, 'simulador');
});

test('custo total da folha com detalhe por cidade', () => {
  const r = perguntar('Quanto custa a folha de pagamento?');
  assert.match(r.texto, /5 colaboradores ativos/);
  assert.match(r.texto, /R\$ 22\.789,70/);
  assert.ok(r.linhas.some((l) => l.startsWith('Bom Jesus (PI): 1')));
});

test('lista por cidade', () => {
  const r = perguntar('Quais colaboradores trabalham em Picos?');
  assert.equal(r.linhas.length, 2);
  assert.match(texto(r), /Carlos Henrique Sousa/);
  assert.match(texto(r), /Ana Beatriz Costa/);
});

test('lista por cargo e contagem', () => {
  assert.equal(perguntar('Quais motoristas temos?').linhas.length, 2);
  assert.match(perguntar('Quantos colaboradores temos em Picos?').texto, /Há 2/);
});

test('desligados não aparecem nas listas', () => {
  const c = colaboradores.map((x) => (x.id === 4 ? { ...x, situacao: 'desligado' } : x));
  const r = perguntar('Quais colaboradores trabalham em Picos?', { colaboradores: c, hoje });
  assert.equal(r.linhas.length, 1);
  assert.ok(!texto(r).includes('Ana Beatriz'));
});

test('quem está com férias perto do limite', () => {
  const comRisco = [...colaboradores, { ...rafael, id: 6, nome: 'Tiago Alves Pereira', cpf: '39053344705', admissao: '2024-12-01' }];
  const r = perguntar('Quem está com as férias vencendo?', { colaboradores: comRisco, hoje });
  assert.match(texto(r), /Tiago Alves Pereira: limite em 01\/12\/2026/);
  assert.equal(r.linhas.length, 1);
});

test('quando ninguém está em risco, informa isso', () => {
  assert.match(perguntar('Alguém com férias vencidas?').texto, /Nenhum colaborador/);
});

test('ficha resumida sem CPF', () => {
  const r = perguntar('Onde trabalha o Rafael?');
  assert.match(r.texto, /Motorista/);
  assert.match(r.texto, /Bom Jesus/);
  assert.match(r.texto, /03\/11\/2026/);
});

/* ----- Privacidade ----- */
test('o assistente nunca informa CPF', () => {
  for (const q of ['Qual o CPF do Carlos?', 'me passa o cpf do rafael', 'CPF da Maria']) {
    const r = perguntar(q);
    assert.match(r.texto, /não informa CPF/);
    assert.ok(!/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(texto(r)), q);
  }
});

test('nome ambíguo pede o nome completo', () => {
  const duplas = [
    { ...rafael, id: 7, nome: 'Maria Souza Lima', cpf: '11144477735' },
    { ...rafael, id: 8, nome: 'Maria Alves Rocha', cpf: '52998224725' },
  ];
  const r = perguntar('Quando vencem as férias da Maria?', { colaboradores: duplas, hoje });
  assert.match(r.texto, /mais de um colaborador/);
  assert.equal(r.linhas.length, 2);
});

test('localizarColaborador escolhe o de mais palavras em comum', () => {
  const duplas = [
    { id: 1, nome: 'Maria Souza Lima' },
    { id: 2, nome: 'Maria Alves Rocha' },
  ];
  const r = localizarColaborador(normalizar('férias da Maria Alves'), duplas);
  assert.equal(r.colaborador.id, 2);
});

/* ----- Procedimentos continuam funcionando com contexto ----- */
test('pergunta de "como fazer" vai para o procedimento, não para os dados', () => {
  assert.equal(perguntar('Como calculo as férias do Rafael?').procedimento.id, 'ferias');
  assert.equal(perguntar('Quais documentos preciso para admitir o Rafael?').procedimento.id, 'admissao');
  assert.equal(perguntar('O Rafael pediu demissão, o que eu faço?').procedimento.id, 'rescisao');
  assert.equal(perguntar('Quando devo pagar o salário do Rafael?').procedimento.id, 'folha');
});

test('procedimentos de prazo trazem o próximo vencimento', () => {
  const r = perguntar('Qual o prazo do FGTS este mês?');
  assert.equal(r.procedimento.id, 'fgts');
  assert.match(r.extra, /20\/11\/2026/);
  assert.match(r.extra, /em 22 dias/);
});

test('sem contexto não há linha de vencimento', () => {
  assert.equal(responder('Qual o prazo do FGTS?', PROCEDIMENTOS).extra, null);
});

test('sem contexto, perguntas sobre pessoas não são respondidas', () => {
  assert.equal(responder('Quanto custa o Rafael?', PROCEDIMENTOS).encontrado, false);
});

/* ----- Falso acerto corrigido e novos procedimentos ----- */
test('atestado médico vai para Atestados e não para Admissão', () => {
  assert.equal(perguntar('Como registro um atestado médico?').procedimento.id, 'atestados');
  assert.equal(responder('Como registro um atestado médico?', PROCEDIMENTOS).procedimento.id, 'atestados');
});

test('vale-transporte e 13º salário têm procedimento próprio', () => {
  assert.equal(perguntar('Como funciona o vale-transporte?').procedimento.id, 'beneficios');
  assert.equal(perguntar('Como pago o 13º salário?').procedimento.id, 'decimo');
  assert.equal(perguntar('Qual o VR da empresa?').procedimento.id, 'beneficios');
});

test('palavras curtas só valem inteiras ("livro" não ativa "vr")', () => {
  const r = perguntar('Quero indicar um livro');
  assert.equal(r.encontrado, false);
  assert.equal(r.incerto, undefined);
});

/* ----- Confirmação quando a evidência é fraca ----- */
test('só palavra genérica: pede confirmação em vez de afirmar', () => {
  const r = perguntar('Preciso de documentos');
  assert.equal(r.encontrado, false);
  assert.equal(r.incerto, true);
  assert.equal(r.sugestao.id, 'admissao');
  assert.match(r.texto, /Você quis dizer/);
});

test('"13" sozinho pede confirmação do 13º salário', () => {
  const r = perguntar('O que é o 13?');
  assert.equal(r.incerto, true);
  assert.equal(r.sugestao.id, 'decimo');
});

test('assunto desconhecido continua orientando o contador', () => {
  const r = perguntar('Qual o melhor time de futebol?');
  assert.equal(r.encontrado, false);
  assert.match(r.texto, /contador/);
});

test('lista de cadastro vazia não quebra o assistente', () => {
  const r = perguntar('Quanto custa o Rafael?', { colaboradores: [], hoje });
  assert.equal(r.encontrado, false);
});

test('todo procedimento tem palavras fortes e passos', () => {
  for (const p of PROCEDIMENTOS) {
    assert.ok(p.palavras.length > 0 && p.passos.length >= 5, p.id);
    assert.ok(Array.isArray(p.palavrasFracas ?? []), p.id);
  }
  assert.equal(PROCEDIMENTOS.length, 9);
});

test('buscar só o nome do colaborador mostra a ficha (sem erro e sem CPF)', () => {
  for (const q of ['Carlos', 'Carlos Henrique Sousa', 'Quem é Maria?', 'dados de José Ribeiro']) {
    const r = perguntar(q);
    assert.equal(r.tipo, 'dados', q);
    assert.ok(!/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(r.texto), 'não pode vazar CPF');
  }
  assert.match(perguntar('Carlos').texto, /Motorista/);
});

test('nome do colaborador em pergunta de procedimento segue para o passo a passo', () => {
  assert.equal(perguntar('Como dar férias para Carlos?').procedimento?.id, 'ferias');
  assert.equal(perguntar('Como fecho a folha de pagamento da Maria?').procedimento?.id, 'folha');
});
