import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { Blocklist, DeviceBlock, DnsStatus, NetworkDevice } from '../core/models';

@Component({
  selector: 'app-blocking',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header><h1>Website blocking</h1><p class="muted">Block sites per device using a built-in DNS filter.</p></header>

  <!-- DNS status -->
  <div class="card" *ngIf="status as s">
    <div class="row-between">
      <div>
        <span class="badge" [class.success]="s.running" [class.danger]="!s.running">
          {{ s.running ? 'Filter running' : 'Filter stopped' }}
        </span>
        <span class="muted small"> · port {{ s.port }} · upstream {{ s.upstream }} · {{ s.blocked }} blocked / {{ s.allowed }} allowed</span>
      </div>
      <div>
        <button *ngIf="!s.running" (click)="start()">Start filter</button>
        <button *ngIf="s.running" class="secondary" (click)="stop()">Stop</button>
      </div>
    </div>
    <div *ngIf="s.lastError" class="small err mt">Error: {{ s.lastError }}</div>
    <details class="mt">
      <summary class="small">How to route your network through this filter</summary>
      <ol class="small setup">
        <li>Start the filter above. It listens on <strong>port {{ s.port }}</strong> of this Mac ({{ thisIp || 'this computer' }}).</li>
        <li *ngIf="s.port !== 53">Port 53 needs admin. Either run the app with <code>sudo</code>, or redirect 53→{{ s.port }}:<br>
          <code>echo "rdr pass inet proto udp from any to any port 53 -&gt; 127.0.0.1 port {{ s.port }}" | sudo pfctl -ef -</code></li>
        <li>Point your <strong>router's DHCP DNS</strong> (or each device's DNS) at this Mac's IP, so all devices resolve through the filter.</li>
        <li>Assign blocklists to devices below. Give this Mac a <strong>DHCP reservation</strong> so its IP stays fixed.</li>
      </ol>
    </details>
  </div>

  <!-- Blocklists -->
  <div class="card">
    <div class="row-between"><h3 style="margin:0">Blocklists</h3>
      <button class="secondary" (click)="newList()">+ New blocklist</button>
    </div>

    <div *ngIf="editing" class="edit-list mt">
      <div class="form-row">
        <div class="field"><label>Name</label><input [(ngModel)]="draftName" placeholder="e.g. Social media"></div>
      </div>
      <div class="field">
        <label>Domains <span class="muted small">(one per line; blocks subdomains too)</span></label>
        <textarea rows="6" [(ngModel)]="draftDomains" placeholder="facebook.com&#10;instagram.com&#10;tiktok.com"></textarea>
      </div>
      <div>
        <button (click)="saveList()" [disabled]="!draftName.trim()">Save</button>
        <button class="secondary" (click)="cancelEdit()">Cancel</button>
      </div>
    </div>

    <div *ngIf="lists.length === 0 && !editing" class="empty">No blocklists yet — create one to get started.</div>
    <div *ngFor="let bl of lists" class="line">
      <span class="badge info">{{ bl.name }}</span>
      <span class="muted small">{{ domainCount(bl) }} domain{{ domainCount(bl) === 1 ? '' : 's' }}</span>
      <span class="spacer"></span>
      <button class="ghost" (click)="editList(bl)">Edit</button>
      <button class="danger" (click)="removeList(bl)">Delete</button>
    </div>
  </div>

  <!-- Per-device assignment -->
  <div class="card">
    <div class="row-between"><h3 style="margin:0">Devices</h3>
      <button class="secondary" (click)="rescan()" [disabled]="scanning">{{ scanning ? 'Scanning…' : 'Rescan devices' }}</button>
    </div>
    <div *ngIf="devices.length === 0" class="empty mt">No devices yet — click <strong>Rescan devices</strong>.</div>
    <p class="small muted mt" *ngIf="lists.length === 0 && devices.length > 0">Create a blocklist above, then check it for a device to block those sites on it.</p>

    <div class="table-wrap" *ngIf="devices.length > 0 && lists.length > 0">
      <table>
        <thead><tr><th>Device</th><th>IP</th><th *ngFor="let bl of lists">{{ bl.name }}</th></tr></thead>
        <tbody>
          <tr *ngFor="let d of devices">
            <td><strong>{{ deviceName(d) }}</strong></td>
            <td class="mono muted">{{ d.ip }}</td>
            <td *ngFor="let bl of lists" class="center">
              <input type="checkbox" [disabled]="!d.mac"
                     [checked]="isAssigned(d.mac, bl.id!)"
                     (change)="toggle(d, bl, $event)">
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="small muted mt">Blocking applies only to devices whose DNS points at this filter. Devices without a MAC can't be targeted individually.</p>
  </div>
  `,
  styles: [`
    .line{display:flex;align-items:center;gap:.5rem;padding:.45rem 0;border-bottom:1px solid var(--border)}
    .spacer{flex:1}
    .setup{line-height:1.7;margin:.4rem 0}
    .setup code{background:var(--surface-alt);padding:0 .3rem;border-radius:4px;word-break:break-all}
    .err{color:var(--danger)}
    .edit-list{border:1px solid var(--border);border-radius:var(--radius);padding:.8rem;background:var(--surface-alt)}
    .table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius);margin-top:.6rem}
    table{width:100%;border-collapse:collapse;min-width:520px}
    th,td{padding:.5rem .7rem;border-bottom:1px solid var(--border);font-size:.9rem;text-align:left}
    th{font-size:.72rem;text-transform:uppercase;color:var(--text-muted)}
    td.center,th:not(:first-child):not(:nth-child(2)){text-align:center}
    .mono{font-family:monospace}
    tbody tr:last-child td{border-bottom:none}
  `]
})
export class BlockingComponent implements OnInit {
  private api = inject(ApiService);

  status: DnsStatus | null = null;
  lists: Blocklist[] = [];
  assignments: DeviceBlock[] = [];
  devices: NetworkDevice[] = [];
  thisIp = '';
  scanning = false;

  editing = false;
  editId: number | null = null;
  draftName = '';
  draftDomains = '';

  ngOnInit() {
    this.api.dnsStatus().subscribe(s => this.status = s);
    this.loadLists();
    this.api.dnsAssignments().subscribe(a => this.assignments = a);
    this.api.networkDevices().subscribe(r => {
      this.devices = r.devices || [];
      this.thisIp = (this.devices.find(d => d.thisComputer)?.ip) || '';
    });
  }

  loadLists() { this.api.blocklists().subscribe(l => this.lists = l); }

  // ----- DNS filter -----
  start() { this.api.dnsStart().subscribe(s => this.status = s); }
  stop() { this.api.dnsStop().subscribe(s => this.status = s); }

  // ----- blocklists -----
  domainCount(bl: Blocklist): number {
    return (bl.domains || '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean).length;
  }
  newList() { this.editing = true; this.editId = null; this.draftName = ''; this.draftDomains = ''; }
  editList(bl: Blocklist) { this.editing = true; this.editId = bl.id!; this.draftName = bl.name; this.draftDomains = bl.domains || ''; }
  cancelEdit() { this.editing = false; this.editId = null; }
  saveList() {
    if (!this.draftName.trim()) return;
    const done = () => { this.editing = false; this.editId = null; this.loadLists(); };
    if (this.editId) this.api.updateBlocklist(this.editId, this.draftName.trim(), this.draftDomains).subscribe(done);
    else this.api.createBlocklist(this.draftName.trim(), this.draftDomains).subscribe(done);
  }
  removeList(bl: Blocklist) {
    if (!confirm(`Delete blocklist "${bl.name}"?`)) return;
    this.api.deleteBlocklist(bl.id!).subscribe(() => {
      this.loadLists();
      this.api.dnsAssignments().subscribe(a => this.assignments = a);
    });
  }

  // ----- device assignment -----
  deviceName(d: NetworkDevice): string {
    return d.label || d.hostname || (d.thisComputer ? 'This computer' : d.ip);
  }
  isAssigned(mac: string | null | undefined, blocklistId: number): boolean {
    return !!mac && this.assignments.some(a => a.mac === mac && a.blocklistId === blocklistId);
  }
  toggle(d: NetworkDevice, bl: Blocklist, ev: Event) {
    if (!d.mac) return;
    const checked = (ev.target as HTMLInputElement).checked;
    const obs = checked ? this.api.dnsAssign(d.mac, bl.id!) : this.api.dnsUnassign(d.mac, bl.id!);
    obs.subscribe(a => this.assignments = a);
  }

  rescan() {
    this.scanning = true;
    this.api.scanNetwork().subscribe({
      next: r => { this.devices = r.devices || []; this.thisIp = (this.devices.find(d => d.thisComputer)?.ip) || ''; this.scanning = false; },
      error: () => this.scanning = false
    });
  }
}
