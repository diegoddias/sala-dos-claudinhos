// Tela de ajustes: quem aparece na sala, apelido e fantasia, agrupados por projeto.
// Lista só as sessões com ponte: o servidor nem manda as outras.

import type { AppConfig, SessionInfo } from '../../../shared/types.ts';
import { COSTUMES, COSTUME_LABELS } from '../../../shared/costume.ts';
import { modeOf, pickVisible } from '../../../shared/visibility.ts';
import { esc } from './markdown.ts';
import { relTime } from './drawer.ts';
import { pixelText } from './pixeltext.ts';
import { P } from '../palette.ts';

const STATE_LABEL = { TRABALHANDO: 'trabalhando', DUVIDA: 'com dúvida', PARADO: 'parada' } as const;

export function projectOf(s: SessionInfo): { key: string; name: string; path: string } {
  if (s.cwd) {
    const name = s.cwd.split(/[\\/]/).filter(Boolean).pop() ?? s.cwd;
    // worktrees do Claude ficam dentro de .claude/worktrees: agrupa com o repositório
    const repo = s.cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/i, '');
    const repoName = repo.split(/[\\/]/).filter(Boolean).pop() ?? name;
    return { key: repo.toLowerCase(), name: repoName, path: repo };
  }
  return { key: s.projectSlug, name: s.projectSlug.replace(/^C--/, '').replace(/-/g, ' '), path: s.projectSlug };
}

export class ConfigPanel {
  private el: HTMLElement;
  private cfg: AppConfig;
  private sessions: SessionInfo[] = [];
  private save: (cfg: AppConfig) => void;
  private filter = '';

  constructor(el: HTMLElement, cfg: AppConfig, save: (cfg: AppConfig) => void) {
    this.el = el;
    this.cfg = cfg;
    this.save = save;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    el.addEventListener('click', (e) => {
      if (e.target === el) this.close();
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  setConfig(cfg: AppConfig): void {
    this.cfg = cfg;
  }

  setSessions(list: SessionInfo[]): void {
    this.sessions = list;
    // não redesenha a lista enquanto a pessoa edita um campo dela
    const editing = this.el.querySelector('.lista')?.contains(document.activeElement);
    if (this.isOpen && !editing) this.renderList();
  }

  open(): void {
    this.el.hidden = false;
    this.render();
    this.el.querySelector<HTMLElement>('.fechar')?.focus();
  }

  close(): void {
    this.el.hidden = true;
    document.getElementById('botao-ajustes')?.focus();
  }

  private commit(): void {
    this.save(this.cfg);
  }

  private render(): void {
    this.el.innerHTML = `
      <div class="painel" role="dialog" aria-modal="true" aria-labelledby="ajustes-titulo">
        <header>
          <h2 id="ajustes-titulo"></h2>
          <button type="button" class="fechar">Fechar ✕</button>
        </header>
        <div class="opcoes">
          <label><input type="checkbox" name="onlyRecent"> Mostrar só as ativas nas últimas
            <input type="number" name="hoursWindow" min="1" max="720" step="1"> horas</label>
          <label>No máximo <input type="number" name="maxAvatars" min="1" max="30" step="1"> claudinhos na sala</label>
          <label><input type="checkbox" name="sound"> Tocar um plim quando alguém ficar com dúvida</label>
          <input type="search" name="filtro" placeholder="Filtrar por título ou pasta" aria-label="Filtrar sessões">
        </div>
        <div class="lista"></div>
        <footer>As escolhas ficam em <code>config.local.json</code>, na pasta da sala.</footer>
      </div>`;
    this.el.querySelector('#ajustes-titulo')!.appendChild(pixelText('AJUSTES DA SALA', P.ink, 2));
    this.el.querySelector('.fechar')!.addEventListener('click', () => this.close());
    const q = <T extends HTMLElement>(sel: string) => this.el.querySelector<T>(sel)!;
    const only = q<HTMLInputElement>('[name=onlyRecent]');
    const hours = q<HTMLInputElement>('[name=hoursWindow]');
    const max = q<HTMLInputElement>('[name=maxAvatars]');
    const sound = q<HTMLInputElement>('[name=sound]');
    only.checked = this.cfg.onlyRecent;
    hours.value = String(this.cfg.hoursWindow);
    max.value = String(this.cfg.maxAvatars);
    sound.checked = this.cfg.sound;
    only.addEventListener('change', () => {
      this.cfg = { ...this.cfg, onlyRecent: only.checked };
      this.commit();
      this.renderList();
    });
    hours.addEventListener('change', () => {
      this.cfg = { ...this.cfg, hoursWindow: Math.max(1, Math.min(720, Number(hours.value) || 24)) };
      this.commit();
      this.renderList();
    });
    max.addEventListener('change', () => {
      this.cfg = { ...this.cfg, maxAvatars: Math.max(1, Math.min(30, Math.round(Number(max.value) || 12))) };
      this.commit();
      this.renderList();
    });
    sound.addEventListener('change', () => {
      this.cfg = { ...this.cfg, sound: sound.checked };
      this.commit();
    });
    q<HTMLInputElement>('[name=filtro]').addEventListener('input', (e) => {
      this.filter = (e.target as HTMLInputElement).value.toLowerCase();
      this.renderList();
    });
    this.renderList();
  }

  private renderList(): void {
    const host = this.el.querySelector<HTMLElement>('.lista');
    if (!host) return;
    const shown = new Set(pickVisible(this.sessions, this.cfg, Date.now()).map((s) => s.id));
    const list = this.sessions.filter(
      (s) => !this.filter || `${s.title} ${s.cwd ?? ''} ${this.cfg.sessions[s.id]?.label ?? ''}`.toLowerCase().includes(this.filter),
    );
    const groups = new Map<string, { name: string; path: string; items: SessionInfo[] }>();
    for (const s of list) {
      const p = projectOf(s);
      const g = groups.get(p.key) ?? { name: p.name, path: p.path, items: [] };
      g.items.push(s);
      groups.set(p.key, g);
    }
    const ordered = [...groups.values()].sort((a, b) => b.items[0].lastActivity - a.items[0].lastActivity);
    if (!ordered.length) {
      host.innerHTML = this.sessions.length
        ? '<p class="vazio">Nenhuma conversa com ponte combina com esse filtro.</p>'
        : '<p class="vazio">Nenhuma conversa com ponte. Peça ao Claude para ligar a ponte numa conversa.</p>';
      return;
    }
    host.innerHTML = ordered
      .map(
        (g) => `
      <section class="grupo">
        <h3>${esc(g.name)} <small title="${esc(g.path)}">${g.items.length} ${g.items.length === 1 ? 'sessão' : 'sessões'} · ${esc(g.path)}</small></h3>
        <table>
          <thead><tr><th>Na sala</th><th>Sessão</th><th>Apelido</th><th>Fantasia</th><th>Situação</th></tr></thead>
          <tbody>${g.items.map((s) => this.row(s, shown.has(s.id))).join('')}</tbody>
        </table>
      </section>`,
      )
      .join('');
    host.querySelectorAll<HTMLElement>('tr[data-id]').forEach((tr) => this.wire(tr));
  }

  private row(s: SessionInfo, inRoom: boolean): string {
    const o = this.cfg.sessions[s.id] ?? {};
    const mode = modeOf(this.cfg, s.id);
    const costumeOpts = [`<option value="">Automática (${esc(COSTUME_LABELS[s.costume as keyof typeof COSTUME_LABELS] ?? s.costume)})</option>`]
      .concat(COSTUMES.map((c) => `<option value="${c}" ${o.costume === c ? 'selected' : ''}>${esc(COSTUME_LABELS[c])}</option>`))
      .join('');
    return `<tr data-id="${s.id}">
      <td><select name="vis" aria-label="Na sala: ${esc(s.title)}">
        <option value="auto" ${mode === 'auto' ? 'selected' : ''}>Auto ${inRoom ? '(está)' : '(fora)'}</option>
        <option value="sempre" ${mode === 'sempre' ? 'selected' : ''}>Sempre</option>
        <option value="nunca" ${mode === 'nunca' ? 'selected' : ''}>Nunca</option>
      </select></td>
      <td class="titulo-sessao"><span class="t">${esc(s.title)}</span>${s.gitBranch ? `<small class="mono">${esc(s.gitBranch)}</small>` : ''}${
        s.archived ? '<small>arquivada</small>' : ''
      }</td>
      <td><input type="text" name="label" maxlength="60" value="${esc(o.label ?? '')}" placeholder="${esc(s.title)}" aria-label="Apelido de ${esc(s.title)}"></td>
      <td><select name="costume" aria-label="Fantasia de ${esc(s.title)}">${costumeOpts}</select></td>
      <td><span class="estado e-${s.state}">${STATE_LABEL[s.state]}</span><small>${esc(relTime(s.lastActivity))}</small></td>
    </tr>`;
  }

  private wire(tr: HTMLElement): void {
    const id = tr.dataset.id!;
    const patch = (fn: (o: AppConfig['sessions'][string]) => void) => {
      const cur = { ...(this.cfg.sessions[id] ?? {}) };
      fn(cur);
      const sessions = { ...this.cfg.sessions };
      if (Object.keys(cur).length) sessions[id] = cur;
      else delete sessions[id];
      this.cfg = { ...this.cfg, sessions };
      this.commit();
    };
    tr.querySelector<HTMLSelectElement>('[name=vis]')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      patch((o) => {
        if (v === 'auto') delete o.visible;
        else o.visible = v === 'sempre';
      });
      this.renderList();
    });
    tr.querySelector<HTMLInputElement>('[name=label]')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLInputElement).value.trim();
      patch((o) => {
        if (v) o.label = v;
        else delete o.label;
      });
    });
    tr.querySelector<HTMLSelectElement>('[name=costume]')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      patch((o) => {
        if (v) o.costume = v;
        else delete o.costume;
      });
    });
  }
}
