export type SurfaceFactory = () => HTMLCanvasElement;

export function makeSurface(size: number, factory?: SurfaceFactory): CanvasRenderingContext2D | null {
  try {
    const canvas = factory ? factory() : typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (!canvas) return null;
    canvas.width = canvas.height = size;
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}
