// --- ESTADO GLOBAL DA APLICAÇÃO ---
let produtos = [];
let clientes = [];
let carrinho = [];
let categoriaAtual = 'Todos';

const TRANSICOES_FRONTEND = {
  'Aguardando confirmação': ['Confirmado', 'Cancelado'],
  'Confirmado': ['Em preparação', 'Cancelado'],
  'Em preparação': ['Saiu para entrega', 'Pronto para retirada', 'Cancelado'],
  'Saiu para entrega': ['Finalizado', 'Cancelado'],
  'Pronto para retirada': ['Finalizado', 'Cancelado'],
  'Finalizado': [],
  'Cancelado': []
};

// --- FORMATADORES E VALIDADORES CLIENT-SIDE ---
function formatarMoeda(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatarCPF(cpf) {
  const n = String(cpf || '').replace(/\D/g, '');
  return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

function formatarTelefone(tel) {
  const n = String(tel || '').replace(/\D/g, '');
  if (n.length === 11) return n.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (n.length === 10) return n.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return tel;
}

function validarCPFLocal(cpf) {
  cpf = cpf.replace(/\D/g, '');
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

function mostrarToast(msg, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = isError ? 'toast error' : 'toast';
  setTimeout(() => toast.classList.add('hidden'), 4200);
}

// --- INICIALIZAÇÃO ---
document.addEventListener('DOMContentLoaded', async () => {
  lucide.createIcons();
  configurarNavegacao();
  configurarEventosFormularioCliente();
  configurarEventosPedido();
  configurarEventosHistorico();
  configurarModal();

  await Promise.all([carregarProdutos(), carregarClientes(), carregarPedidos()]);
});

// --- NAVEGAÇÃO ENTRE ABAS ---
function configurarNavegacao() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));

      btn.classList.add('active');
      const secId = `sec-${btn.dataset.section}`;
      document.getElementById(secId).classList.add('active');

      if (btn.dataset.section === 'historico') await carregarPedidos();
      if (btn.dataset.section === 'admin') await carregarDashboard();
    });
  });
}

// --- CARDÁPIO E CARRINHO ---
async function carregarProdutos() {
  const res = await fetch('/api/produtos');
  produtos = await res.json();
  renderizarProdutos();
}

document.getElementById('categoryFilters').addEventListener('click', (e) => {
  if (!e.target.classList.contains('cat-btn')) return;
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
  e.target.classList.add('active');
  categoriaAtual = e.target.dataset.cat;
  renderizarProdutos();
});

function renderizarProdutos() {
  const grid = document.getElementById('productsGrid');
  const filtrados = categoriaAtual === 'Todos'
    ? produtos
    : produtos.filter(p => p.categoria === categoriaAtual);

  grid.innerHTML = filtrados.map(prod => {
    const indisponivel = prod.disponivel !== 1;
    return `
      <article class="product-card ${indisponivel ? 'unavailable' : ''}">
        <div class="product-img-wrapper">
          <span class="product-code">Cód. #${String(prod.id_produto).padStart(3, '0')}</span>
          <span class="product-cat-tag">${prod.categoria}</span>
          <img src="${prod.imagem}" alt="${prod.nome}" onerror="this.src='https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80'" />
        </div>
        <div class="product-body">
          <h4>${prod.nome}</h4>
          <p class="product-desc">${prod.descricao}</p>
          <div class="product-footer">
            <span class="product-price">${formatarMoeda(prod.preco)}</span>
            ${indisponivel
              ? `<span class="status-badge st-cancelado">Indisponível</span>`
              : `<div class="add-controls">
                  <input type="number" min="1" max="50" value="1" id="qtd-${prod.id_produto}" class="qty-input" />
                  <button class="btn-primary" onclick="adicionarAoCarrinho(${prod.id_produto})">
                    Adicionar
                  </button>
                </div>`
            }
          </div>
        </div>
      </article>
    `;
  }).join('');
}

window.adicionarAoCarrinho = function(idProduto) {
  const produto = produtos.find(p => p.id_produto === idProduto);
  if (!produto || produto.disponivel !== 1) {
    return mostrarToast('Este produto está indisponível.', true);
  }

  const inputQtd = document.getElementById(`qtd-${idProduto}`);
  const qtd = parseInt(inputQtd.value, 10);
  if (isNaN(qtd) || qtd <= 0) {
    return mostrarToast('Informe uma quantidade válida maior que zero.', true);
  }

  const existente = carrinho.find(item => item.id_produto === idProduto);
  if (existente) {
    existente.quantidade += qtd;
  } else {
    carrinho.push({
      id_produto: produto.id_produto,
      nome: produto.nome,
      preco: Number(produto.preco),
      quantidade: qtd
    });
  }

  inputQtd.value = 1;
  atualizarCarrinhoUI();
  mostrarToast(`"${produto.nome}" adicionado ao carrinho.`);
};

window.alterarQtdCarrinho = function(idProduto, delta) {
  const index = carrinho.findIndex(i => i.id_produto === idProduto);
  if (index === -1) return;

  carrinho[index].quantidade += delta;
  if (carrinho[index].quantidade <= 0) {
    carrinho.splice(index, 1);
  }
  atualizarCarrinhoUI();
};

function atualizarCarrinhoUI() {
  const container = document.getElementById('cartItems');
  const countBadge = document.getElementById('cartCount');

  const totalItens = carrinho.reduce((acc, i) => acc + i.quantidade, 0);
  countBadge.textContent = `${totalItens} ${totalItens === 1 ? 'item' : 'itens'}`;

  if (carrinho.length === 0) {
    container.innerHTML = `<p class="empty-msg">Seu carrinho está vazio. Adicione itens do cardápio.</p>`;
  } else {
    container.innerHTML = carrinho.map(item => `
      <div class="cart-item">
        <div class="cart-item-info">
          <strong>${item.nome}</strong>
          <span>${item.quantidade}x ${formatarMoeda(item.preco)} = <b>${formatarMoeda(item.preco * item.quantidade)}</b></span>
        </div>
        <div class="cart-item-actions">
          <button type="button" class="mini-btn" onclick="alterarQtdCarrinho(${item.id_produto}, -1)">-</button>
          <span>${item.quantidade}</span>
          <button type="button" class="mini-btn" onclick="alterarQtdCarrinho(${item.id_produto}, 1)">+</button>
        </div>
      </div>
    `).join('');
  }

  recalcularTotaisPedido();
}

function recalcularTotaisPedido() {
  const subtotal = carrinho.reduce((acc, i) => acc + (i.preco * i.quantidade), 0);
  const tipo = document.getElementById('pedidoTipo').value;
  const taxa = tipo === 'Entrega' ? 8.00 : 0.00;
  let desconto = parseFloat(document.getElementById('pedidoDesconto').value) || 0;
  if (desconto < 0) desconto = 0;
  if (desconto > subtotal) desconto = subtotal;

  const total = Math.max(0, subtotal + taxa - desconto);

  document.getElementById('resumoSubtotal').textContent = formatarMoeda(subtotal);
  document.getElementById('resumoTaxa').textContent = formatarMoeda(taxa);
  document.getElementById('resumoDesconto').textContent = `- ${formatarMoeda(desconto)}`;
  document.getElementById('resumoTotal').textContent = formatarMoeda(total);
}

// --- CONFIGURAÇÃO DO FORMULÁRIO DE PEDIDOS ---
function configurarEventosPedido() {
  const selectTipo = document.getElementById('pedidoTipo');
  const grupoEndereco = document.getElementById('grupoEnderecoEntrega');
  const selectCliente = document.getElementById('pedidoCliente');
  const inputEndereco = document.getElementById('pedidoEndereco');

  selectTipo.addEventListener('change', () => {
    if (selectTipo.value === 'Entrega') {
      grupoEndereco.classList.remove('hidden');
      const cli = clientes.find(c => c.id_cliente == selectCliente.value);
      if (cli && !inputEndereco.value) inputEndereco.value = cli.endereco;
    } else {
      grupoEndereco.classList.add('hidden');
    }
    recalcularTotaisPedido();
  });

  selectCliente.addEventListener('change', () => {
    const cli = clientes.find(c => c.id_cliente == selectCliente.value);
    if (cli && selectTipo.value === 'Entrega') {
      inputEndereco.value = cli.endereco;
    }
  });

  document.getElementById('pedidoDesconto').addEventListener('input', recalcularTotaisPedido);

  document.getElementById('formPedido').addEventListener('submit', async (e) => {
    e.preventDefault();

    const idCliente = selectCliente.value;
    if (!idCliente) {
      return mostrarToast('Selecione um cliente cadastrado antes de finalizar.', true);
    }
    if (carrinho.length === 0) {
      return mostrarToast('Adicione pelo menos um produto ao pedido.', true);
    }
    if (selectTipo.value === 'Entrega' && inputEndereco.value.trim().length < 8) {
      return mostrarToast('Informe o endereço completo para entrega.', true);
    }

    const payload = {
      id_cliente: Number(idCliente),
      itens: carrinho.map(i => ({ id_produto: i.id_produto, quantidade: i.quantidade })),
      forma_pagamento: document.getElementById('pedidoPagamento').value,
      tipo_pedido: selectTipo.value,
      endereco_entrega: inputEndereco.value.trim(),
      observacoes: document.getElementById('pedidoObs').value.trim(),
      desconto: parseFloat(document.getElementById('pedidoDesconto').value) || 0
    };

    try {
      const res = await fetch('/api/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        return mostrarToast(data.erro || 'Erro ao registrar pedido.', true);
      }

      mostrarToast(`${data.mensagem} Total: ${formatarMoeda(data.valor_total)}`);
      carrinho = [];
      document.getElementById('formPedido').reset();
      grupoEndereco.classList.add('hidden');
      atualizarCarrinhoUI();
      await carregarPedidos();
    } catch (err) {
      mostrarToast('Falha de comunicação com o servidor.', true);
    }
  });
}

// --- CLIENTES (CADASTRO E LISTAGEM) ---
async function carregarClientes() {
  const res = await fetch('/api/clientes');
  clientes = await res.json();

  // Atualiza select de clientes na tela de pedidos
  const select = document.getElementById('pedidoCliente');
  select.innerHTML = `<option value="">Selecione um cliente...</option>` +
    clientes.map(c => `<option value="${c.id_cliente}">${c.nome} — CPF: ${formatarCPF(c.cpf)}</option>`).join('');

  // Atualiza tabela de clientes
  const tbody = document.getElementById('tabelaClientes');
  tbody.innerHTML = clientes.map(c => `
    <tr>
      <td>#${c.id_cliente}</td>
      <td><strong>${c.nome}</strong><br><small>${c.email}</small></td>
      <td>${formatarCPF(c.cpf)}</td>
      <td>${formatarTelefone(c.telefone)}</td>
      <td>${c.data_cadastro.split('-').reverse().join('/')}</td>
    </tr>
  `).join('');
}

function configurarEventosFormularioCliente() {
  const cpfInput = document.getElementById('cliCpf');
  const telInput = document.getElementById('cliTelefone');

  // Máscara automática de CPF
  cpfInput.addEventListener('input', (e) => {
    let v = e.target.value.replace(/\D/g, '').slice(0, 11);
    v = v.replace(/(\d{3})(\d)/, '$1.$2');
    v = v.replace(/(\d{3})(\d)/, '$1.$2');
    v = v.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
    e.target.value = v;
  });

  // Máscara automática de Telefone
  telInput.addEventListener('input', (e) => {
    let v = e.target.value.replace(/\D/g, '').slice(0, 11);
    if (v.length > 6) {
      v = v.replace(/^(\d{2})(\d{4,5})(\d{4}).*/, '($1) $2-$3');
    } else if (v.length > 2) {
      v = v.replace(/^(\d{2})(\d+)/, '($1) $2');
    }
    e.target.value = v;
  });

  document.getElementById('formCliente').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('clienteFeedback');
    feedback.classList.add('hidden');

    const nome = document.getElementById('cliNome').value.trim();
    const cpf = cpfInput.value.trim();
    const telefone = telInput.value.trim();
    const email = document.getElementById('cliEmail').value.trim();
    const endereco = document.getElementById('cliEndereco').value.trim();

    if (nome.length < 3) return exibirFeedbackCliente('Informe o nome completo (mínimo 3 letras).', true);
    if (!validarCPFLocal(cpf)) return exibirFeedbackCliente('CPF inválido. Verifique os números.', true);
    if (telefone.replace(/\D/g, '').length < 10) return exibirFeedbackCliente('Telefone inválido com DDD.', true);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return exibirFeedbackCliente('E-mail inválido.', true);
    if (endereco.length < 8) return exibirFeedbackCliente('Informe o endereço completo.', true);

    try {
      const res = await fetch('/api/clientes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome, cpf, telefone, email, endereco })
      });
      const data = await res.json();

      if (!res.ok) {
        return exibirFeedbackCliente(data.erro || 'Erro ao cadastrar.', true);
      }

      exibirFeedbackCliente(data.mensagem, false);
      document.getElementById('formCliente').reset();
      await carregarClientes();
    } catch (err) {
      exibirFeedbackCliente('Erro de conexão com o servidor.', true);
    }
  });
}

function exibirFeedbackCliente(msg, isError) {
  const box = document.getElementById('clienteFeedback');
  box.textContent = msg;
  box.className = `feedback-box ${isError ? 'error' : 'success'}`;
}

// --- HISTÓRICO E GESTÃO DE STATUS ---
function configurarEventosHistorico() {
  document.getElementById('btnFiltrar').addEventListener('click', carregarPedidos);
  document.getElementById('btnLimparFiltros').addEventListener('click', () => {
    document.getElementById('filtroBusca').value = '';
    document.getElementById('filtroData').value = '';
    document.getElementById('filtroStatus').value = '';
    carregarPedidos();
  });
  document.getElementById('btnAtualizarAdmin').addEventListener('click', carregarDashboard);
}

function getClasseStatus(status) {
  const mapa = {
    'Aguardando confirmação': 'st-aguardando',
    'Confirmado': 'st-confirmado',
    'Em preparação': 'st-preparacao',
    'Saiu para entrega': 'st-entrega',
    'Pronto para retirada': 'st-retirada',
    'Finalizado': 'st-finalizado',
    'Cancelado': 'st-cancelado'
  };
  return mapa[status] || '';
}

async function carregarPedidos() {
  const busca = document.getElementById('filtroBusca').value;
  const data = document.getElementById('filtroData').value;
  const status = document.getElementById('filtroStatus').value;

  const params = new URLSearchParams();
  if (busca) params.append('busca', busca);
  if (data) params.append('data', data);
  if (status) params.append('status', status);

  const res = await fetch(`/api/pedidos?${params.toString()}`);
  const pedidos = await res.json();

  const tbody = document.getElementById('tabelaPedidos');
  if (pedidos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;">Nenhum pedido encontrado.</td></tr>`;
    return;
  }

  tbody.innerHTML = pedidos.map(p => {
    const resumoItens = p.itens.map(i => `${i.quantidade}x ${i.produto_nome}`).join(', ');
    const dataBR = p.data_pedido.split('-').reverse().join('/');

    // Filtra apenas próximas transições válidas conforme tipo de pedido
    let proximos = (TRANSICOES_FRONTEND[p.status] || []).filter(st => {
      if (st === 'Saiu para entrega' && p.tipo_pedido !== 'Entrega') return false;
      if (st === 'Pronto para retirada' && p.tipo_pedido !== 'Retirada no local') return false;
      return true;
    });

    const selectStatusHtml = proximos.length > 0
      ? `<select onchange="alterarStatusPedido(${p.id_pedido}, this.value)" style="padding:5px; font-size:0.8rem; margin-top:4px;">
           <option value="">Alterar status...</option>
           ${proximos.map(st => `<option value="${st}">${st}</option>`).join('')}
         </select>`
      : '';

    return `
      <tr>
        <td><strong>#${p.id_pedido}</strong></td>
        <td>${p.cliente_nome}<br><small>CPF: ${formatarCPF(p.cliente_cpf)}</small></td>
        <td>${dataBR}<br><small>${p.hora_pedido}</small></td>
        <td style="max-width:230px;"><small>${resumoItens}</small></td>
        <td><strong>${formatarMoeda(p.valor_total)}</strong></td>
        <td>${p.forma_pagamento}<br><small>${p.tipo_pedido}</small></td>
        <td>
          <span class="status-badge ${getClasseStatus(p.status)}">${p.status}</span>
          <br>${selectStatusHtml}
        </td>
        <td>
          <button class="btn-secondary" style="padding:6px 10px; font-size:0.8rem;" onclick="verDetalhesPedido(${p.id_pedido})">
            Detalhes
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

window.alterarStatusPedido = async function(idPedido, novoStatus) {
  if (!novoStatus) return;

  if (novoStatus === 'Cancelado') {
    const confirmar = confirm(`Tem certeza que deseja CANCELAR o Pedido #${idPedido}? Esta ação não poderá ser desfeita.`);
    if (!confirmar) {
      await carregarPedidos();
      return;
    }
  }

  try {
    const res = await fetch(`/api/pedidos/${idPedido}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ novo_status: novoStatus })
    });
    const data = await res.json();

    if (!res.ok) {
      mostrarToast(data.erro || 'Erro ao alterar status.', true);
    } else {
      mostrarToast(data.mensagem);
    }
    await carregarPedidos();
  } catch (err) {
    mostrarToast('Erro de comunicação ao atualizar status.', true);
  }
};

// --- DETALHES E COMPROVANTE ---
window.verDetalhesPedido = async function(idPedido) {
  const res = await fetch(`/api/pedidos/${idPedido}`);
  const p = await res.json();
  if (!res.ok) return mostrarToast(p.erro, true);

  const dataBR = p.data_pedido.split('-').reverse().join('/');
  const area = document.getElementById('areaImpressao');

  area.innerHTML = `
    <div class="receipt-header">
      <h3>SABOR & ARTE BISTRÔ</h3>
      <p>Comprovante de Pedido <strong>#${p.id_pedido}</strong></p>
      <small>Emitido em ${dataBR} às ${p.hora_pedido} (Horário de Brasília)</small>
    </div>

    <p><strong>Cliente:</strong> ${p.cliente_nome} (CPF: ${formatarCPF(p.cliente_cpf)})</p>
    <p><strong>Telefone:</strong> ${formatarTelefone(p.cliente_telefone)}</p>
    <p><strong>Modalidade:</strong> ${p.tipo_pedido} — <strong>Pagamento:</strong> ${p.forma_pagamento}</p>
    <p><strong>Endereço:</strong> ${p.endereco_entrega}</p>
    <p><strong>Status Atual:</strong> ${p.status}</p>
    ${p.observacoes ? `<p><strong>Observações:</strong> ${p.observacoes}</p>` : ''}

    <table class="receipt-table">
      <thead>
        <tr>
          <th>Item</th>
          <th>Qtd</th>
          <th>Unit.</th>
          <th>Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${p.itens.map(i => `
          <tr>
            <td>${i.produto_nome}</td>
            <td>${i.quantidade}</td>
            <td>${formatarMoeda(i.preco_unitario)}</td>
            <td>${formatarMoeda(i.subtotal)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div style="text-align:right; margin-top:10px;">
      <p>Subtotal: ${formatarMoeda(p.subtotal)}</p>
      <p>Taxa de Entrega: ${formatarMoeda(p.taxa_entrega)}</p>
      <p>Desconto: - ${formatarMoeda(p.desconto)}</p>
      <h4 style="margin-top:6px; font-size:1.15rem;">TOTAL: ${formatarMoeda(p.valor_total)}</h4>
    </div>

    <div style="margin-top:14px; border-top:1px dashed #ccc; padding-top:8px;">
      <strong>Histórico de Movimentações:</strong>
      <ul style="margin-left:18px; font-size:0.8rem; margin-top:4px;">
        ${p.historico_status.map(h => `
          <li>${h.status_novo} — <em>${h.data_hora_alteracao}</em></li>
        `).join('')}
      </ul>
    </div>
  `;

  document.getElementById('modalPedido').classList.remove('hidden');
};

function configurarModal() {
  const modal = document.getElementById('modalPedido');
  document.getElementById('btnFecharModal').addEventListener('click', () => modal.classList.add('hidden'));
  document.getElementById('btnFecharModalRodape').addEventListener('click', () => modal.classList.add('hidden'));
  document.getElementById('btnImprimirComprovante').addEventListener('click', () => window.print());
}

// --- PAINEL ADMINISTRATIVO ---
async function carregarDashboard() {
  const res = await fetch('/api/dashboard');
  const d = await res.json();

  document.getElementById('kpiFaturamento').textContent = formatarMoeda(d.faturamento_total);
  document.getElementById('kpiTotalPedidos').textContent = d.total_pedidos;
  document.getElementById('kpiAndamento').textContent = d.pedidos_andamento;
  document.getElementById('kpiFinalizados').textContent = d.pedidos_finalizados;
  document.getElementById('kpiClientes').textContent = d.total_clientes;

  const tbody = document.getElementById('tabelaMaisVendidos');
  if (d.mais_vendidos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;">Nenhuma venda registrada ainda.</td></tr>`;
    return;
  }

  tbody.innerHTML = d.mais_vendidos.map(item => `
    <tr>
      <td>#${String(item.id_produto).padStart(3, '0')}</td>
      <td><strong>${item.nome}</strong></td>
      <td>${item.categoria}</td>
      <td>${item.total_vendido} un.</td>
      <td><strong>${formatarMoeda(item.receita_gerada)}</strong></td>
    </tr>
  `).join('');
}