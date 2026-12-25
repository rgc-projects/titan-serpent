import { LabShell } from './lab/ui/LabShell';

export interface DevLabHooks {
  onOpen?: () => void;
  onClose?: () => void;
}

let activeShell: LabShell | null = null;
let activeHooks: DevLabHooks | null = null;
let fabButton: HTMLButtonElement | null = null;

export function isDevLabOpen(): boolean {
  return activeShell !== null;
}

export function closeDevLab(): void {
  if (!activeShell) return;
  const hooks = activeHooks;
  activeShell.dispose();
  activeShell = null;
  activeHooks = null;
  if (fabButton) fabButton.style.display = '';
  hooks?.onClose?.();
}

export function toggleDevLab(hooks?: DevLabHooks): boolean {
  if (activeShell) {
    closeDevLab();
    return false;
  }
  activeHooks = hooks ?? null;
  activeHooks?.onOpen?.();
  if (fabButton) fabButton.style.display = 'none';
  activeShell = new LabShell(() => closeDevLab());
  return true;
}

export function mountDevLabFab(hooks?: DevLabHooks): void {
  if (fabButton || document.getElementById('titan-dev-lab-fab')) return;
  const btn = document.createElement('button');
  btn.id = 'titan-dev-lab-fab';
  btn.type = 'button';
  btn.className = 'titan-lab-fab';
  btn.innerHTML = '<span>🧪 实验室</span><span class="titan-lab-fab-k">F9</span>';
  btn.title = '打开《泰坦巨蟒》独立实机开发实验室（零存档污染，正式包 0 字节）';
  btn.addEventListener('click', () => toggleDevLab(hooks));
  document.body.appendChild(btn);
  fabButton = btn;
}
