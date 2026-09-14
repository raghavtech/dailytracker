import ForceGraph from 'force-graph';
import { GraphNode, SYNAPSE_COLORS, SynapseType, THOUGHT_ICONS, ThoughtGraphData } from '../../core/brain.models';

interface GNode extends GraphNode { x?: number; y?: number; fx?: number; fy?: number; }
interface GLink { source: number | GNode; target: number | GNode; w: number; t: SynapseType; }

export interface ThoughtGraphCallbacks {
  onNode(id: number): void;
  onHover(node: GraphNode | null): void;
}

/**
 * Levels 1–2: a readable 2D force graph of a region, or of one thought and its
 * neighbourhood. Nodes glow in their region colour, links are coloured by why
 * they exist, and signals flow along links touching active thoughts.
 */
export class ThoughtGraph {
  private fg: ForceGraph<GNode, GLink>;
  private resizeObserver: ResizeObserver;
  private hoverId: number | null = null;
  private centerId: number | null = null;
  private mode: 'region' | 'thought' = 'thought';
  private fitted = false;

  constructor(private host: HTMLElement, private cb: ThoughtGraphCallbacks) {
    this.fg = new ForceGraph<GNode, GLink>(host)
      .backgroundColor('rgba(0,0,0,0)')
      .nodeId('id')
      .nodeLabel(() => '')
      .autoPauseRedraw(false)
      .cooldownTicks(140)
      .d3VelocityDecay(0.28)
      .nodeCanvasObject((n, ctx, scale) => this.drawNode(n, ctx, scale))
      .nodePointerAreaPaint((n, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, this.radius(n) * 1.8, 0, 2 * Math.PI);
        ctx.fill();
      })
      .linkColor(l => hexA(SYNAPSE_COLORS[l.t], 0.18 + 0.55 * l.w))
      .linkWidth(l => 0.4 + 2.4 * l.w)
      .linkDirectionalParticles(l => (this.endActivation(l) > 0.2 ? 2 : 0))
      .linkDirectionalParticleWidth(2.4)
      .linkDirectionalParticleSpeed(l => 0.004 + 0.006 * l.w)
      .linkDirectionalParticleColor(() => '#ffe3a1')
      .onNodeClick(n => this.cb.onNode(n.id))
      .onNodeHover(n => {
        this.hoverId = n?.id ?? null;
        host.style.cursor = n ? 'pointer' : 'grab';
        this.cb.onHover(n ?? null);
      })
      .onEngineStop(() => {
        if (!this.fitted) {
          this.fitted = true;
          this.fg.zoomToFit(600, 70);
        }
      });
    this.resizeObserver = new ResizeObserver(() => this.fg.width(host.clientWidth).height(host.clientHeight));
    this.resizeObserver.observe(host);
  }

  setData(data: ThoughtGraphData, mode: 'region' | 'thought', centerId?: number) {
    this.mode = mode;
    this.centerId = centerId ?? null;
    this.fitted = false;
    const nodes: GNode[] = data.nodes.map(n => ({ ...n }));
    const center = nodes.find(n => n.id === centerId);
    if (center) { center.fx = 0; center.fy = 0; }
    const links: GLink[] = data.links.map(l => ({ source: l.a, target: l.b, w: l.w, t: l.t }));
    this.fg.d3Force('charge')?.['strength'](mode === 'thought' ? -420 : -260);
    this.fg.d3Force('link')?.['distance']((l: GLink) => (mode === 'thought' ? 70 : 45) + 80 * (1 - l.w));
    this.fg.d3Force('gravity', gravity(mode === 'thought' ? 0.02 : 0.05));
    this.fg.graphData({ nodes, links });
    this.fg.width(this.host.clientWidth).height(this.host.clientHeight);
    setTimeout(() => this.fg.zoomToFit(500, 70), 900);
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.fg.pauseAnimation();
    this.fg._destructor();
    this.host.innerHTML = '';
  }

  private radius(n: GNode): number {
    const base = 3.5 + 6 * n.strength;
    if (n.id === this.centerId) return base * 1.7 + 3;
    return n.bridge ? base * 0.7 : base;
  }

  private endActivation(l: GLink): number {
    const s = l.source as GNode, t = l.target as GNode;
    return Math.max(s?.activation ?? 0, t?.activation ?? 0);
  }

  private drawNode(n: GNode, ctx: CanvasRenderingContext2D, scale: number) {
    const x = n.x!, y = n.y!;
    // A node can be painted before the simulation has positioned it.
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const r = this.radius(n);
    const act = Math.min(1, n.activation);
    const t = performance.now() / 1000;
    const pulse = 1 + 0.25 * act * Math.sin(t * 3 + n.id);
    const isCenter = n.id === this.centerId;
    const hovered = n.id === this.hoverId;
    const alpha = n.bridge ? 0.5 : 1;

    const halo = r * (2.6 + 1.8 * act) * pulse;
    const g = ctx.createRadialGradient(x, y, 0, x, y, halo);
    g.addColorStop(0, hexA(n.color, (0.35 + 0.45 * act) * alpha));
    g.addColorStop(1, hexA(n.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, halo, 0, 2 * Math.PI);
    ctx.fill();

    ctx.fillStyle = hexA(n.color, alpha);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();

    if (isCenter || hovered || n.type === 'INSIGHT') {
      ctx.strokeStyle = n.type === 'INSIGHT' ? 'rgba(255,215,140,0.95)' : 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.4 / scale;
      ctx.beginPath();
      ctx.arc(x, y, r + 2.5 / scale + (isCenter ? 2 : 0), 0, 2 * Math.PI);
      ctx.stroke();
    }

    const showLabel = isCenter || hovered
      || (this.mode === 'thought' ? n.hop <= 1 || scale > 2.2 : scale > 1.8 || (!n.bridge && (n.strength > 0.6 || act > 0.3)));
    if (!showLabel) return;
    const fontSize = (isCenter ? 14 : 11.5) / scale;
    ctx.font = `${isCenter ? 600 : 500} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const label = `${THOUGHT_ICONS[n.type]} ${truncate(n.title, isCenter || hovered ? 60 : 34)}`;
    const ty = y + r + 4 / scale;
    ctx.fillStyle = 'rgba(4,5,12,0.65)';
    const w = ctx.measureText(label).width;
    ctx.fillRect(x - w / 2 - 3 / scale, ty - 1 / scale, w + 6 / scale, fontSize + 3 / scale);
    ctx.fillStyle = n.bridge ? 'rgba(210,214,240,0.7)' : 'rgba(236,238,255,0.96)';
    ctx.fillText(label, x, ty);
  }
}

/** Gentle pull toward the origin so disconnected clusters stay in frame. */
function gravity(k: number) {
  let nodes: GNode[] = [];
  const force = (alpha: number) => {
    for (const n of nodes) {
      (n as any).vx -= (n.x ?? 0) * k * alpha;
      (n as any).vy -= (n.y ?? 0) * k * alpha;
    }
  };
  force.initialize = (ns: GNode[]) => { nodes = ns; };
  return force;
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const r = parseInt(v.slice(0, 2), 16), g = parseInt(v.slice(2, 4), 16), b = parseInt(v.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}
