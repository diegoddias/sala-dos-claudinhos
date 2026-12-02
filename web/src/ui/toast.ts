// Avisos curtos no canto da tela.

export function toast(text: string, ms = 4200): void {
  const host = document.getElementById('avisos')!;
  const el = document.createElement('div');
  el.className = 'aviso';
  el.setAttribute('role', 'status');
  el.textContent = text;
  host.appendChild(el);
  setTimeout(() => {
    el.classList.add('saindo');
    setTimeout(() => el.remove(), 300);
  }, ms);
}
