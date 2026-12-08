const express = require('express');
const sqlite3 = require('sqlite3');
const { open } = require('sqlite');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let db;

// --- FUNÇÕES UTILITÁRIAS DE DATA/HORA (America/Sao_Paulo) ---
function getBrasilDateTime() {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now); // YYYY-MM-DD

  const timePart = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(now); // HH:MM:SS

  return {
    data: datePart,
    hora: timePart,
    timestamp: `${datePart} ${timePart}`
  };
}

// --- VALIDAÇÕES RIGOROSAS NO SERVIDOR ---
function limparNumeros(str) {
  return String(str || '').replace(/\D/g, '');
}

function validarCPF(cpf) {
  cpf = limparNumeros(cpf);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(cpf.charAt(i)) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf.charAt(9))) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(cpf.charAt(i)) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  return resto === parseInt(cpf.charAt(10));
}

function validarEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function validarTelefone(telefone) {
  const nums = limparNumeros(telefone);
  return nums.length === 10 || nums.length === 11;
}

// --- MÁQUINA DE ESTADOS PARA STATUS DE PEDIDOS ---
const TRANSICOES_VALIDAS = {
  'Aguardando confirmação': ['Confirmado', 'Cancelado'],
  'Confirmado': ['Em preparação', 'Cancelado'],
  'Em preparação': ['Saiu para entrega', 'Pronto para retirada', 'Cancelado'],
  'Saiu para entrega': ['Finalizado', 'Cancelado'],
  'Pronto para retirada': ['Finalizado', 'Cancelado'],
  'Finalizado': [],
  'Cancelado': []
};

// --- INICIALIZAÇÃO DO BANCO DE DADOS ---
async function initDB() {
  db = await open({
    filename: path.join(__dirname, 'database.sqlite'),
    driver: sqlite3.Database
  });

  await db.exec('PRAGMA foreign_keys = ON;');

  await db.exec(`
    CREATE TABLE IF NOT EXISTS CLIENTES (
      id_cliente INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      cpf TEXT NOT NULL UNIQUE,
      telefone TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      endereco TEXT NOT NULL,
      data_cadastro TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS PRODUTOS (
      id_produto INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      descricao TEXT NOT NULL,
      categoria TEXT NOT NULL,
      preco REAL NOT NULL CHECK(preco >= 0),
      imagem TEXT NOT NULL,
      disponivel INTEGER NOT NULL DEFAULT 1 CHECK(disponivel IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS PEDIDOS (
      id_pedido INTEGER PRIMARY KEY AUTOINCREMENT,
      id_cliente INTEGER NOT NULL,
      data_pedido TEXT NOT NULL,
      hora_pedido TEXT NOT NULL,
      forma_pagamento TEXT NOT NULL,
      tipo_pedido TEXT NOT NULL,
      endereco_entrega TEXT,
      observacoes TEXT,
      subtotal REAL NOT NULL,
      taxa_entrega REAL NOT NULL DEFAULT 0,
      desconto REAL NOT NULL DEFAULT 0,
      valor_total REAL NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY (id_cliente) REFERENCES CLIENTES(id_cliente) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS ITENS_PEDIDO (
      id_item INTEGER PRIMARY KEY AUTOINCREMENT,
      id_pedido INTEGER NOT NULL,
      id_produto INTEGER NOT NULL,
      quantidade INTEGER NOT NULL CHECK(quantidade > 0),
      preco_unitario REAL NOT NULL,
      subtotal REAL NOT NULL,
      FOREIGN KEY (id_pedido) REFERENCES PEDIDOS(id_pedido) ON DELETE CASCADE,
      FOREIGN KEY (id_produto) REFERENCES PRODUTOS(id_produto) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS HISTORICO_STATUS (
      id_historico INTEGER PRIMARY KEY AUTOINCREMENT,
      id_pedido INTEGER NOT NULL,
      status_anterior TEXT,
      status_novo TEXT NOT NULL,
      data_hora_alteracao TEXT NOT NULL,
      FOREIGN KEY (id_pedido) REFERENCES PEDIDOS(id_pedido) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_clientes_cpf ON CLIENTES(cpf);
    CREATE INDEX IF NOT EXISTS idx_pedidos_cliente ON PEDIDOS(id_cliente);
    CREATE INDEX IF NOT EXISTS idx_pedidos_data ON PEDIDOS(data_pedido);
    CREATE INDEX IF NOT EXISTS idx_pedidos_status ON PEDIDOS(status);
    CREATE INDEX IF NOT EXISTS idx_itens_pedido ON ITENS_PEDIDO(id_pedido);
  `);

  // Popula produtos iniciais caso a tabela esteja vazia
  const countProd = await db.get('SELECT COUNT(*) AS total FROM PRODUTOS');
  if (countProd.total === 0) {
    const produtosIniciais = [
      // Hambúrgueres
      ['Smash Duplo Artesanal', 'Dois blends de 100g na chapa, queijo cheddar inglês, cebola caramelizada e maionese defumada no pão brioche.', 'Hambúrgueres', 34.90, 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=600&q=80', 1],
      ['Bistrô Trufado Burger', 'Hambúrguer 180g de angus, queijo brie empanado, rúcula fresca e aioli de trufas negras.', 'Hambúrgueres', 42.50, 'https://images.unsplash.com/photo-1594212699903-ec8a3eca50f5?auto=format&fit=crop&w=600&q=80', 1],
      ['Veggie Grão-de-Bico', 'Hambúrguer artesanal de grão-de-bico com especiarias, queijo coalho grelhado, tomate confit e pesto.', 'Hambúrgueres', 31.00, 'https://images.unsplash.com/photo-1520072959219-c595dc870360?auto=format&fit=crop&w=600&q=80', 0],
      // Pizzas
      ['Margherita Verace', 'Massa de fermentação natural 48h, molho de tomate pelati italiano, mozzarella de búfala e manjericão fresco.', 'Pizzas', 56.00, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=600&q=80', 1],
      ['Parma & Rúcula', 'Mozzarella fior di latte, presunto de Parma maturado 18 meses, rúcula selvagem e lascas de grana padano.', 'Pizzas', 68.00, 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=600&q=80', 1],
      // Massas
      ['Fettuccine Alfredo com Escalope', 'Massa fresca artesanal envolta em creme de parmesão 24 meses, acompanhada de escalope de filé mignon.', 'Massas', 54.90, 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=600&q=80', 1],
      ['Ravioli de Brie e Damasco', 'Massa recheada com queijo brie e damasco turco ao molho de manteiga noisette, sálvia e amêndoas laminadas.', 'Massas', 49.90, 'https://images.unsplash.com/photo-1551183053-bf91a1d81141?auto=format&fit=crop&w=600&q=80', 1],
      // Porções
      ['Batata Rústica com Alecrim', 'Batatas selecionadas assadas e finalizadas na fritadeira com alho confitado, alecrim fresco e páprica.', 'Porções', 26.00, 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=600&q=80', 1],
      ['Dadinhos de Tapioca com Geleia', '12 unidades crocantes de tapioca com queijo coalho, servidos com geleia artesanal de pimenta biquinho.', 'Porções', 29.50, 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=600&q=80', 1],
      // Bebidas
      ['Soda Italiana de Maçã Verde', 'Xarope artesanal de maçã verde, água com gás, gelo cristalino e lâminas de limão siciliano.', 'Bebidas', 14.50, 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=600&q=80', 1],
      ['Suco Natural de Laranja 400ml', 'Espremido na hora, sem adição de açúcar ou conservantes.', 'Bebidas', 12.00, 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=600&q=80', 1],
      // Sobremesas
      ['Petit Gâteau de Chocolate Belga', 'Bolo quente de chocolate 70% cacau com interior cremoso e sorvete artesanal de fava de baunilha.', 'Sobremesas', 27.90, 'https://images.unsplash.com/photo-1624353365286-3f8d62daad51?auto=format&fit=crop&w=600&q=80', 1],
      ['Tiramisù Clássico', 'Camadas de biscoito savoiardi embebido em café espresso, creme mascarpone e cacau em pó alcalino.', 'Sobremesas', 25.00, 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=600&q=80', 1]
    ];

    const stmt = await db.prepare(`
      INSERT INTO PRODUTOS (nome, descricao, categoria, preco, imagem, disponivel)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const p of produtosIniciais) {
      await stmt.run(p);
    }
    await stmt.finalize();
  }
}

// ================= ROTAS DA API =================

// 1. CLIENTES
app.get('/api/clientes', async (req, res) => {
  try {
    const clientes = await db.all('SELECT * FROM CLIENTES ORDER BY nome ASC');
    res.json(clientes);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar clientes.' });
  }
});

app.post('/api/clientes', async (req, res) => {
  try {
    const { nome, cpf, telefone, email, endereco } = req.body;

    if (!nome || nome.trim().length < 3) {
      return res.status(400).json({ erro: 'O nome completo deve ter no mínimo 3 caracteres.' });
    }
    if (!validarCPF(cpf)) {
      return res.status(400).json({ erro: 'CPF inválido. Verifique os dígitos informados.' });
    }
    if (!validarTelefone(telefone)) {
      return res.status(400).json({ erro: 'Telefone inválido. Informe DDD + número (10 ou 11 dígitos).' });
    }
    if (!validarEmail(email)) {
      return res.status(400).json({ erro: 'E-mail em formato inválido.' });
    }
    if (!endereco || endereco.trim().length < 8) {
      return res.status(400).json({ erro: 'Informe um endereço completo (rua, número, bairro).' });
    }

    const cpfLimpo = limparNumeros(cpf);
    const emailLimpo = email.trim().toLowerCase();
    const telefoneLimpo = limparNumeros(telefone);
    const { data } = getBrasilDateTime();

    // Verifica duplicidade de CPF ou E-mail
    const existente = await db.get(
      'SELECT cpf, email FROM CLIENTES WHERE cpf = ? OR email = ?',
      [cpfLimpo, emailLimpo]
    );
    if (existente) {
      if (existente.cpf === cpfLimpo) {
        return res.status(409).json({ erro: 'Já existe um cliente cadastrado com este CPF.' });
      }
      return res.status(409).json({ erro: 'Já existe um cliente cadastrado com este e-mail.' });
    }

    const result = await db.run(
      `INSERT INTO CLIENTES (nome, cpf, telefone, email, endereco, data_cadastro)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [nome.trim(), cpfLimpo, telefoneLimpo, emailLimpo, endereco.trim(), data]
    );

    const novoCliente = await db.get('SELECT * FROM CLIENTES WHERE id_cliente = ?', [result.lastID]);
    res.status(201).json({
      mensagem: 'Cliente cadastrado com sucesso!',
      cliente: novoCliente
    });
  } catch (err) {
    res.status(500).json({ erro: 'Erro interno ao cadastrar cliente.' });
  }
});

// 2. PRODUTOS (CARDÁPIO)
app.get('/api/produtos', async (req, res) => {
  try {
    const produtos = await db.all('SELECT * FROM PRODUTOS ORDER BY categoria, id_produto');
    res.json(produtos);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao carregar cardápio.' });
  }
});

// Alternar disponibilidade de produto (útil para gestão)
app.patch('/api/produtos/:id/disponibilidade', async (req, res) => {
  try {
    const { id } = req.params;
    const prod = await db.get('SELECT * FROM PRODUTOS WHERE id_produto = ?', [id]);
    if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });

    const novoStatus = prod.disponivel === 1 ? 0 : 1;
    await db.run('UPDATE PRODUTOS SET disponivel = ? WHERE id_produto = ?', [novoStatus, id]);
    res.json({ mensagem: 'Disponibilidade atualizada.', disponivel: novoStatus });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao atualizar disponibilidade.' });
  }
});

// 3. PEDIDOS (CRIAÇÃO COM TRANSAÇÃO E RECÁLCULO NO SERVIDOR)
app.post('/api/pedidos', async (req, res) => {
  const {
    id_cliente,
    itens,
    forma_pagamento,
    tipo_pedido,
    endereco_entrega,
    observacoes,
    desconto
  } = req.body;

  // Validações iniciais
  if (!id_cliente) {
    return res.status(400).json({ erro: 'Selecione um cliente cadastrado para o pedido.' });
  }
  if (!Array.isArray(itens) || itens.length === 0) {
    return res.status(400).json({ erro: 'O pedido deve conter pelo menos um produto.' });
  }

  const formasValidas = ['Dinheiro', 'PIX', 'Cartão'];
  if (!formasValidas.includes(forma_pagamento)) {
    return res.status(400).json({ erro: 'Forma de pagamento inválida.' });
  }

  const tiposValidos = ['Retirada no local', 'Entrega'];
  if (!tiposValidos.includes(tipo_pedido)) {
    return res.status(400).json({ erro: 'Tipo de pedido inválido.' });
  }

  if (tipo_pedido === 'Entrega' && (!endereco_entrega || endereco_entrega.trim().length < 8)) {
    return res.status(400).json({ erro: 'O endereço de entrega é obrigatório para pedidos com entrega.' });
  }

  try {
    // Verifica se cliente existe
    const cliente = await db.get('SELECT * FROM CLIENTES WHERE id_cliente = ?', [id_cliente]);
    if (!cliente) {
      return res.status(404).json({ erro: 'Cliente não encontrado no banco de dados.' });
    }

    // Inicia Transação Atômica
    await db.exec('BEGIN TRANSACTION;');

    let subtotalCalculado = 0;
    const itensProcessados = [];

    for (const item of itens) {
      const qtd = Number(item.quantidade);
      if (!Number.isInteger(qtd) || qtd <= 0) {
        await db.exec('ROLLBACK;');
        return res.status(400).json({ erro: 'Quantidade inválida para um dos produtos.' });
      }

      const produtoDB = await db.get(
        'SELECT id_produto, nome, preco, disponivel FROM PRODUTOS WHERE id_produto = ?',
        [item.id_produto]
      );

      if (!produtoDB) {
        await db.exec('ROLLBACK;');
        return res.status(404).json({ erro: `Produto ID ${item.id_produto} não encontrado.` });
      }

      if (produtoDB.disponivel !== 1) {
        await db.exec('ROLLBACK;');
        return res.status(400).json({ erro: `O produto "${produtoDB.nome}" está indisponível no momento.` });
      }

      // Usa exclusivamente o preço do banco no momento da compra
      const precoUnitario = Number(produtoDB.preco);
      const subtotalItem = Number((precoUnitario * qtd).toFixed(2));
      subtotalCalculado = Number((subtotalCalculado + subtotalItem).toFixed(2));

      itensProcessados.push({
        id_produto: produtoDB.id_produto,
        quantidade: qtd,
        preco_unitario: precoUnitario,
        subtotal: subtotalItem
      });
    }

    // Regra de Taxa de Entrega e Desconto recalculados no servidor
    const taxaEntrega = tipo_pedido === 'Entrega' ? 8.00 : 0.00;
    let descontoAplicado = Number(desconto) || 0;
    if (descontoAplicado < 0) descontoAplicado = 0;
    if (descontoAplicado > subtotalCalculado) descontoAplicado = subtotalCalculado;
    descontoAplicado = Number(descontoAplicado.toFixed(2));

    const valorTotal = Number((subtotalCalculado + taxaEntrega - descontoAplicado).toFixed(2));

    const { data, hora, timestamp } = getBrasilDateTime();
    const statusInicial = 'Aguardando confirmação';

    const resultPedido = await db.run(
      `INSERT INTO PEDIDOS (
        id_cliente, data_pedido, hora_pedido, forma_pagamento, tipo_pedido,
        endereco_entrega, observacoes, subtotal, taxa_entrega, desconto, valor_total, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id_cliente,
        data,
        hora,
        forma_pagamento,
        tipo_pedido,
        tipo_pedido === 'Entrega' ? endereco_entrega.trim() : 'Retirada no balcão',
        (observacoes || '').trim(),
        subtotalCalculado,
        taxaEntrega,
        descontoAplicado,
        valorTotal,
        statusInicial
      ]
    );

    const idPedido = resultPedido.lastID;

    for (const itemProc of itensProcessados) {
      await db.run(
        `INSERT INTO ITENS_PEDIDO (id_pedido, id_produto, quantidade, preco_unitario, subtotal)
         VALUES (?, ?, ?, ?, ?)`,
        [idPedido, itemProc.id_produto, itemProc.quantidade, itemProc.preco_unitario, itemProc.subtotal]
      );
    }

    // Registra histórico inicial de status
    await db.run(
      `INSERT INTO HISTORICO_STATUS (id_pedido, status_anterior, status_novo, data_hora_alteracao)
       VALUES (?, ?, ?, ?)`,
      [idPedido, null, statusInicial, timestamp]
    );

    await db.exec('COMMIT;');

    res.status(201).json({
      mensagem: `Pedido #${idPedido} registrado com sucesso!`,
      id_pedido: idPedido,
      valor_total: valorTotal,
      data_pedido: data,
      hora_pedido: hora
    });
  } catch (err) {
    await db.exec('ROLLBACK;');
    res.status(500).json({ erro: 'Erro ao processar o pedido. Nenhuma alteração foi salva.' });
  }
});

// 4. LISTAR E PESQUISAR PEDIDOS
app.get('/api/pedidos', async (req, res) => {
  try {
    const { busca, data, status } = req.query;

    let query = `
      SELECT 
        p.*,
        c.nome AS cliente_nome,
        c.cpf AS cliente_cpf,
        c.telefone AS cliente_telefone
      FROM PEDIDOS p
      INNER JOIN CLIENTES c ON p.id_cliente = c.id_cliente
      WHERE 1=1
    `;
    const params = [];

    if (busca && busca.trim() !== '') {
      const termo = busca.trim();
      const termoNumerico = limparNumeros(termo);
      if (/^\d+$/.test(termo) && termo.length <= 6) {
        query += ` AND (p.id_pedido = ? OR c.cpf LIKE ?)`;
        params.push(Number(termo), `%${termo}%`);
      } else {
        query += ` AND (c.nome LIKE ? OR c.cpf LIKE ?)`;
        params.push(`%${termo}%`, `%${termoNumerico || termo}%`);
      }
    }

    if (data && data.trim() !== '') {
      query += ` AND p.data_pedido = ?`;
      params.push(data.trim());
    }

    if (status && status.trim() !== '') {
      query += ` AND p.status = ?`;
      params.push(status.trim());
    }

    query += ` ORDER BY p.id_pedido DESC`;

    const pedidos = await db.all(query, params);

    // Anexa resumo dos itens para cada pedido
    for (const ped of pedidos) {
      ped.itens = await db.all(
        `SELECT ip.*, pr.nome AS produto_nome
         FROM ITENS_PEDIDO ip
         INNER JOIN PRODUTOS pr ON ip.id_produto = pr.id_produto
         WHERE ip.id_pedido = ?`,
        [ped.id_pedido]
      );
    }

    res.json(pedidos);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao consultar histórico de pedidos.' });
  }
});

// 5. DETALHES COMPLETOS DE UM PEDIDO (INCLUINDO LOG DE STATUS)
app.get('/api/pedidos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pedido = await db.get(
      `SELECT p.*, c.nome AS cliente_nome, c.cpf AS cliente_cpf, c.telefone AS cliente_telefone, c.email AS cliente_email
       FROM PEDIDOS p
       INNER JOIN CLIENTES c ON p.id_cliente = c.id_cliente
       WHERE p.id_pedido = ?`,
      [id]
    );

    if (!pedido) {
      return res.status(404).json({ erro: 'Pedido não encontrado.' });
    }

    pedido.itens = await db.all(
      `SELECT ip.*, pr.nome AS produto_nome, pr.categoria
       FROM ITENS_PEDIDO ip
       INNER JOIN PRODUTOS pr ON ip.id_produto = pr.id_produto
       WHERE ip.id_pedido = ?`,
      [id]
    );

    pedido.historico_status = await db.all(
      `SELECT * FROM HISTORICO_STATUS WHERE id_pedido = ? ORDER BY id_historico ASC`,
      [id]
    );

    res.json(pedido);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar detalhes do pedido.' });
  }
});

// 6. ATUALIZAR STATUS DO PEDIDO (COM VALIDAÇÃO DE TRANSIÇÃO E LOG DE DATA/HORA)
app.patch('/api/pedidos/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { novo_status } = req.body;

    const pedido = await db.get('SELECT * FROM PEDIDOS WHERE id_pedido = ?', [id]);
    if (!pedido) {
      return res.status(404).json({ erro: 'Pedido não encontrado.' });
    }

    const permitidos = TRANSICOES_VALIDAS[pedido.status] || [];
    if (!permitidos.includes(novo_status)) {
      return res.status(400).json({
        erro: `Transição inválida: não é permitido alterar de "${pedido.status}" para "${novo_status}".`
      });
    }

    // Validação coerente com o tipo de pedido
    if (novo_status === 'Saiu para entrega' && pedido.tipo_pedido !== 'Entrega') {
      return res.status(400).json({ erro: 'Pedidos de retirada não podem receber status "Saiu para entrega".' });
    }
    if (novo_status === 'Pronto para retirada' && pedido.tipo_pedido !== 'Retirada no local') {
      return res.status(400).json({ erro: 'Pedidos de entrega não podem receber status "Pronto para retirada".' });
    }

    const { timestamp } = getBrasilDateTime();

    await db.exec('BEGIN TRANSACTION;');
    await db.run('UPDATE PEDIDOS SET status = ? WHERE id_pedido = ?', [novo_status, id]);
    await db.run(
      `INSERT INTO HISTORICO_STATUS (id_pedido, status_anterior, status_novo, data_hora_alteracao)
       VALUES (?, ?, ?, ?)`,
      [id, pedido.status, novo_status, timestamp]
    );
    await db.exec('COMMIT;');

    res.json({
      mensagem: `Status do pedido #${id} atualizado para "${novo_status}".`,
      status: novo_status,
      alterado_em: timestamp
    });
  } catch (err) {
    await db.exec('ROLLBACK;');
    res.status(500).json({ erro: 'Erro ao atualizar status do pedido.' });
  }
});

// 7. PAINEL ADMINISTRATIVO (MÉTRICAS REAIS DO SQLITE)
app.get('/api/dashboard', async (req, res) => {
  try {
    const totalPedidos = await db.get('SELECT COUNT(*) AS total FROM PEDIDOS');
    const totalClientes = await db.get('SELECT COUNT(*) AS total FROM CLIENTES');
    const faturamento = await db.get(
      `SELECT COALESCE(SUM(valor_total), 0) AS total
       FROM PEDIDOS
       WHERE status != 'Cancelado'`
    );
    const emAndamento = await db.get(
      `SELECT COUNT(*) AS total
       FROM PEDIDOS
       WHERE status IN ('Aguardando confirmação', 'Confirmado', 'Em preparação', 'Saiu para entrega', 'Pronto para retirada')`
    );
    const finalizados = await db.get(
      `SELECT COUNT(*) AS total FROM PEDIDOS WHERE status = 'Finalizado'`
    );
    const maisVendidos = await db.all(
      `SELECT 
         pr.id_produto,
         pr.nome,
         pr.categoria,
         SUM(ip.quantidade) AS total_vendido,
         SUM(ip.subtotal) AS receita_gerada
       FROM ITENS_PEDIDO ip
       INNER JOIN PEDIDOS p ON ip.id_pedido = p.id_pedido
       INNER JOIN PRODUTOS pr ON ip.id_produto = pr.id_produto
       WHERE p.status != 'Cancelado'
       GROUP BY pr.id_produto
       ORDER BY total_vendido DESC
       LIMIT 5`
    );

    res.json({
      total_pedidos: totalPedidos.total,
      total_clientes: totalClientes.total,
      faturamento_total: Number(faturamento.total.toFixed(2)),
      pedidos_andamento: emAndamento.total,
      pedidos_finalizados: finalizados.total,
      mais_vendidos: maisVendidos
    });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao carregar dados do painel administrativo.' });
  }
});

initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`Servidor rodando com sucesso em http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('Falha ao inicializar banco de dados:', err);
});