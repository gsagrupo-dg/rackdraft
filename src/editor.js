// Herramientas de edición de la planta: selección, mover, copiar, matriz, medir, zoom y órdenes.
import * as ed from './core/edit';
import { PX_PER_MM } from './core/model';
import { engineeringCatalog } from './core/engineering-systems';

const NS = 'http://www.w3.org/2000/svg';

export function initEditor(ctx) {
  const { state, svg } = ctx;
  const wrap = document.querySelector('#canvasWrap');
  let clipboard = [], gesture = null, base = null, spaceDown = false;

  const options = engineeringCatalog.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
  const bar = document.createElement('div');
  bar.className = 'edit-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Edición');
  const button = (cmd, label, title) => `<button type="button" data-cmd="${cmd}" title="${title}">${label}</button>`;
  bar.innerHTML = [
    button('move', '✥ Mover', 'Mover con punto base (M)'),
    button('copy', '⧉ Copiar', 'Copiar con punto base (CO)'),
    button('duplicate', 'Duplicar', 'Duplicar al lado (Ctrl+D)'),
    button('rotate', '⟳ Girar', 'Girar 90° (R)'),
    button('mirrorx', '⇋ Simetría', 'Invertir posiciones en horizontal'),
    button('array', '▦ Matriz', 'Repetir en filas y columnas (AR)'),
    button('alignleft', '⇤ Alinear', 'Alinear por la izquierda'),
    button('aligntop', '⤒ Alinear', 'Alinear por arriba'),
    button('distribute', '⇹ Repartir', 'Repartir huecos iguales en horizontal'),
    button('measure', '📏 Medir', 'Distancia entre dos puntos (DI)'),
    button('delete', '✕ Borrar', 'Borrar la selección (Supr)'),
    `<select data-insert aria-label="Insertar sistema"><option value="">＋ Insertar sistema…</option>${options}</select>`,
    `<select data-change aria-label="Cambiar sistema de la selección"><option value="">⇄ Cambiar a…</option>${options}</select>`,
  ].join('');
  wrap.before(bar);

  const command = document.createElement('form');
  command.className = 'command-line';
  command.innerHTML = `<label for="cmdInput">Orden</label><input id="cmdInput" autocomplete="off" placeholder="M mover · CO copiar · RO girar · AR matriz · E borrar · DI medir · dx,dy en mm"><span id="cmdHint"></span>`;
  wrap.after(command);
  const input = command.querySelector('input');

  const dialog = document.createElement('dialog');
  dialog.className = 'array-dialog';
  dialog.innerHTML = `<form method="dialog"><h3>Matriz</h3>
    <label>Filas<input name="rows" type="number" min="1" max="50" value="2" required></label>
    <label>Columnas<input name="cols" type="number" min="1" max="50" value="1" required></label>
    <label>Pasillo entre filas (mm)<input name="gapY" type="number" min="0" max="100000" value="3000" required></label>
    <label>Hueco entre columnas (mm)<input name="gapX" type="number" min="0" max="100000" value="0" required></label>
    <menu><button value="cancel" formnovalidate>Cancelar</button><button value="ok">Crear</button></menu></form>`;
  document.body.append(dialog);

  const hint = text => { command.querySelector('#cmdHint').textContent = text; };
  const planOnly = () => state.view === 'Planta' || (ctx.toast('Edita desde la vista Planta.'), false);
  const visible = () => state.components.filter(c => !state.hiddenLayers[c.layer]);
  const picked = () => state.components.filter(c => state.selectedIds.includes(c.id) && !state.hiddenLayers[c.layer]);
  const makeId = () => `el-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const snap = v => { const step = state.snap ? 5 : 1; return Math.round(v / step) * step; };

  function select(ids) {
    state.selectedIds = ids;
    state.selectedId = ids.includes(state.selectedId) ? state.selectedId : ids[0] ?? null;
    ctx.refresh();
  }
  function change(action, message) {
    if (!planOnly()) return;
    const items = picked();
    if (!items.length) { ctx.toast('Selecciona primero uno o varios elementos.'); return; }
    ctx.record();
    action(items);
    ctx.refresh();
    ctx.toast(message);
  }
  function add(created, message) {
    if (!created.length) return;
    ctx.record();
    state.components.push(...created);
    select(created.map(c => c.id));
    ctx.toast(message);
  }
  function setMode(mode) {
    state.activeTool = mode;
    base = null;
    clearOverlay();
    ctx.updateToolButtons();
    bar.querySelectorAll('[data-cmd]').forEach(b => b.classList.toggle('active', b.dataset.cmd === mode));
    hint(mode === 'measure' ? 'Marca el primer punto' : mode === 'move' || mode === 'copy' ? 'Marca el punto base o escribe dx,dy' : '');
  }
  function startPointTool(mode) {
    if (!planOnly()) return;
    if (mode !== 'measure' && !picked().length) { ctx.toast('Selecciona primero uno o varios elementos.'); return; }
    setMode(mode);
  }
  function displace(mode, dx, dy) {
    if (mode === 'copy') add(ed.copies(picked(), state.components, dx, dy, makeId), 'Copia creada');
    else change(items => ed.move(items, dx, dy), 'Elementos movidos');
  }

  const commands = {
    move: () => startPointTool('move'),
    copy: () => startPointTool('copy'),
    measure: () => startPointTool('measure'),
    duplicate: () => planOnly() && add(ed.copies(picked(), state.components, 40, 40, makeId), 'Duplicado'),
    rotate: () => change(ed.rotate90, 'Girado 90°'),
    mirrorx: () => change(items => ed.mirror(items, 'x'), 'Simetría aplicada'),
    alignleft: () => change(items => ed.align(items, 'left'), 'Alineado a la izquierda'),
    aligntop: () => change(items => ed.align(items, 'top'), 'Alineado arriba'),
    distribute: () => picked().length < 3 ? ctx.toast('Selecciona al menos tres elementos.') : change(items => ed.distribute(items, 'x'), 'Huecos repartidos'),
    array: () => { if (!planOnly()) return; if (!picked().length) { ctx.toast('Selecciona primero uno o varios elementos.'); return; } dialog.returnValue = ''; dialog.showModal(); },
    delete: () => change(items => {
      const ids = new Set(items.map(i => i.id));
      state.components = state.components.filter(c => !ids.has(c.id));
      state.selectedIds = []; state.selectedId = null;
    }, 'Eliminado'),
    selectall: () => planOnly() && select(visible().map(c => c.id)),
    paste: () => planOnly() && add(ed.copies(clipboard, state.components, 40, 40, makeId), 'Pegado'),
    fit: () => { state.viewBox = null; ctx.refresh(); },
  };
  const run = name => commands[name]?.();

  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'ok') return;
    const data = new FormData(dialog.querySelector('form'));
    const [rows, cols, gapX, gapY] = ['rows', 'cols', 'gapX', 'gapY'].map(k => Number(data.get(k)));
    const items = picked();
    if (rows * cols * items.length > 500) { ctx.toast('La matriz supera 500 elementos.'); return; }
    add(ed.array(items, state.components, rows, cols, gapX * PX_PER_MM, gapY * PX_PER_MM, makeId), `Matriz ${rows} × ${cols} creada`);
  });
  bar.addEventListener('click', e => { const b = e.target.closest('[data-cmd]'); if (b) run(b.dataset.cmd); });
  bar.addEventListener('change', e => {
    const id = e.target.value;
    if (!id) return;
    if (e.target.matches('[data-insert]')) { setMode('select'); ctx.insertSystem(id); }
    else ctx.changeSystem(id);
    e.target.value = '';
    e.target.blur();
  });

  const aliases = { M: 'move', MOVER: 'move', CO: 'copy', CP: 'copy', COPIAR: 'copy', E: 'delete', BORRAR: 'delete', RO: 'rotate', R: 'rotate', GIRAR: 'rotate', MI: 'mirrorx', AR: 'array', MATRIZ: 'array', DI: 'measure', MEDIR: 'measure', AL: 'alignleft', TODO: 'selectall', Z: 'fit' };
  command.addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    const offset = ed.parseOffset(text);
    if (offset) {
      const mode = state.activeTool === 'copy' ? 'copy' : 'move';
      displace(mode, offset.dx * PX_PER_MM, offset.dy * PX_PER_MM);
      setMode('select');
    } else if (aliases[text.toUpperCase()]) run(aliases[text.toUpperCase()]);
    else if (text) ctx.toast(`Orden no reconocida: ${text}`);
    input.value = '';
    input.blur();
  });

  // --- Ratón ---
  const local = e => {
    const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  };
  const overlay = document.createElementNS(NS, 'g');
  overlay.setAttribute('class', 'edit-overlay');
  svg.append(overlay);
  const clearOverlay = () => { overlay.innerHTML = ''; };
  const measureLine = (a, b) => {
    const mm = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / PX_PER_MM);
    overlay.innerHTML = `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/><text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 6}" text-anchor="middle">${mm.toLocaleString('es-ES')} mm</text>`;
    return mm;
  };
  const point = e => { const p = local(e); return { x: snap(p.x), y: snap(p.y) }; };
  const viewBox = () => { const [x, y, w, h] = svg.getAttribute('viewBox').split(' ').map(Number); return { x, y, w, h }; };

  svg.addEventListener('pointerdown', e => {
    if (state.view !== 'Planta') return;
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      gesture = { type: 'pan', at: local(e) };
    } else if (e.button !== 0) {
      return;
    } else if (['move', 'copy', 'measure'].includes(state.activeTool)) {
      const p = point(e);
      if (!base) { base = p; hint(state.activeTool === 'measure' ? 'Marca el segundo punto' : 'Marca el destino o escribe dx,dy'); }
      else if (state.activeTool === 'measure') { const mm = measureLine(base, p); base = null; hint(`Distancia: ${mm.toLocaleString('es-ES')} mm · Esc para salir`); }
      else { const mode = state.activeTool, from = base; setMode('select'); displace(mode, p.x - from.x, p.y - from.y); }
      e.preventDefault();
      return;
    } else if (state.activeTool === 'select') {
      const id = e.target.closest('.component')?.dataset.id;
      const p = local(e);
      if (id) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          select(state.selectedIds.includes(id) ? state.selectedIds.filter(i => i !== id) : [...state.selectedIds, id]);
          e.preventDefault();
          return;
        }
        state.selectedId = id;
        select(state.selectedIds.includes(id) ? state.selectedIds : [id]);
        gesture = { type: 'drag', at: p, start: picked().map(c => ({ c, x: c.x, y: c.y })), moved: false, before: ctx.snapshot() };
      } else gesture = { type: 'box', at: p, additive: e.shiftKey };
    } else return;
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  svg.addEventListener('pointermove', e => {
    if (state.view !== 'Planta') return;
    const p = local(e);
    ctx.coords(p);
    if (!gesture) {
      if (base && state.activeTool === 'measure') measureLine(base, point(e));
      else if (base) overlay.innerHTML = `<line x1="${base.x}" y1="${base.y}" x2="${p.x}" y2="${p.y}"/>`;
      return;
    }
    if (gesture.type === 'pan') {
      const v = viewBox();
      state.viewBox = { ...v, x: v.x - (p.x - gesture.at.x), y: v.y - (p.y - gesture.at.y) };
      svg.setAttribute('viewBox', Object.values(state.viewBox).join(' '));
    } else if (gesture.type === 'drag') {
      const dx = snap(p.x - gesture.at.x), dy = snap(p.y - gesture.at.y);
      if (!gesture.moved && !dx && !dy) return;
      gesture.moved = true;
      state.dragging = true;
      for (const s of gesture.start) { s.c.x = s.x + dx; s.c.y = s.y + dy; }
      ctx.redraw();
    } else {
      const a = gesture.at;
      overlay.innerHTML = `<rect class="${p.x < a.x ? 'crossing' : 'window'}" x="${Math.min(a.x, p.x)}" y="${Math.min(a.y, p.y)}" width="${Math.abs(p.x - a.x)}" height="${Math.abs(p.y - a.y)}"/>`;
    }
  });

  const finish = e => {
    if (!gesture) return;
    const g = gesture; gesture = null;
    if (g.type === 'drag') {
      state.dragging = null;
      if (g.moved) { ctx.record(g.before); ctx.toast('Posición actualizada'); }
      ctx.refresh();
    } else if (g.type === 'box') {
      const p = local(e);
      clearOverlay();
      const found = Math.hypot(p.x - g.at.x, p.y - g.at.y) < 3 ? [] : ed.boxSelect(visible(), g.at.x, g.at.y, p.x, p.y);
      select(g.additive ? [...new Set([...state.selectedIds, ...found])] : found);
    }
  };
  svg.addEventListener('pointerup', finish);
  svg.addEventListener('pointercancel', finish);

  function zoom(factor, center) {
    if (state.view !== 'Planta') return;
    const v = viewBox();
    const w = Math.min(60000, Math.max(200, v.w * factor)), k = w / v.w;
    const c = center ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    state.viewBox = { x: c.x - (c.x - v.x) * k, y: c.y - (c.y - v.y) * k, w, h: v.h * k };
    ctx.refresh();
  }
  svg.addEventListener('wheel', e => {
    if (state.view !== 'Planta') return;
    e.preventDefault();
    zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, local(e));
  }, { passive: false });

  // --- Teclado ---
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      setMode('select');
      for (const id of ['#exportModal', '#engineeringModal', '#layersPanel']) document.querySelector(id).classList.add('hidden');
      return;
    }
    if (e.target.matches('input, textarea, select') || dialog.open || document.querySelector('.export-modal:not(.hidden), .engineering-modal:not(.hidden)')) return;
    const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.code === 'Space') { spaceDown = true; e.preventDefault(); return; }
    if (mod && key === 'c') { clipboard = structuredClone(picked()); if (clipboard.length) ctx.toast(`${clipboard.length} copiado(s)`); }
    else if (mod && key === 'v') { e.preventDefault(); run('paste'); }
    else if (mod && key === 'd') { e.preventDefault(); run('duplicate'); }
    else if (mod && key === 'a') { e.preventDefault(); run('selectall'); }
    else if (mod || e.altKey) return;
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); run('delete'); }
    else if (key === 'm') run('move');
    else if (key === 'c') run('copy');
    else if (key === 'r') run('rotate');
    else if (e.key.startsWith('Arrow') && picked().length) {
      e.preventDefault();
      const step = (e.shiftKey ? 1000 : 100) * PX_PER_MM;
      const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      displace('move', dx, dy);
    }
  });
  document.addEventListener('keyup', e => { if (e.code === 'Space') spaceDown = false; });

  return { zoom, fit: () => run('fit'), delete: () => run('delete'), setMode };
}
