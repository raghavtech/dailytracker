import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { NetworkDevice } from '../core/models';

@Component({
  selector: 'app-network',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <header class="row-between">
    <div>
      <h1>Network</h1>
      <p class="muted">Computers and devices on your home network.</p>
    </div>
    <button (click)="scan()" [disabled]="scanning">{{ scanning ? 'Scanning…' : 'Scan network' }}</button>
  </header>

  <div class="small muted mb" *ngIf="scannedAt">Last scan: {{ scannedAt | date:'medium' }} · {{ devices.length }} device{{ devices.length === 1 ? '' : 's' }}</div>
  <div class="small muted mb" *ngIf="scanning">Pinging the local network — this takes a few seconds…</div>

  <div *ngIf="!scanning && devices.length === 0" class="empty">
    No devices yet — click <strong>Scan network</strong> to discover computers on your network.
  </div>

  <div class="table-wrap" *ngIf="devices.length > 0">
    <table>
      <thead>
        <tr><th></th><th>Name</th><th>IP address</th><th>MAC</th><th>Vendor</th></tr>
      </thead>
      <tbody>
        <tr *ngFor="let d of devices" [class.me]="d.thisComputer">
          <td><span class="dot" [class.on]="d.online"></span></td>
          <td>
            <ng-container *ngIf="editingMac !== d.mac">
              <span class="name">{{ displayName(d) }}</span>
              <span *ngIf="d.thisComputer" class="badge info">you</span>
              <button *ngIf="d.mac" class="ghost edit" (click)="startEdit(d)"
                      [title]="d.label ? 'Rename' : 'Name this device'">✎</button>
            </ng-container>
            <span *ngIf="editingMac === d.mac" class="edit-row">
              <input [(ngModel)]="editValue" placeholder="e.g. Mahathi's laptop"
                     (keyup.enter)="saveEdit(d)" (keyup.escape)="cancelEdit()" autofocus>
              <button (click)="saveEdit(d)">Save</button>
              <button class="ghost" (click)="cancelEdit()">Cancel</button>
            </span>
          </td>
          <td class="mono">{{ d.ip }}</td>
          <td class="mono muted">{{ d.mac || '—' }}</td>
          <td class="muted">{{ d.vendor || 'Unknown' }}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <p class="small muted mt" *ngIf="devices.length > 0">
    Green = responded to this scan; grey = seen recently but didn't respond (asleep/off).
    Some phones show a randomized MAC and no name — that's normal.
  </p>
  `,
  styles: [`
    .mb{margin-bottom:.8rem}
    .table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius)}
    table{width:100%;border-collapse:collapse;min-width:640px}
    th,td{text-align:left;padding:.55rem .7rem;border-bottom:1px solid var(--border);font-size:.9rem}
    th{font-size:.72rem;text-transform:uppercase;letter-spacing:.03em;color:var(--text-muted)}
    tbody tr:last-child td{border-bottom:none}
    tr.me{background:rgba(79,70,229,.06)}
    .mono{font-family:monospace}
    .name{font-weight:600;margin-right:.4rem}
    .edit{border:none;background:transparent;cursor:pointer;color:var(--text-muted);font-size:.85rem}
    .edit:hover{color:var(--primary)}
    .edit-row{display:flex;gap:.35rem;align-items:center}
    .edit-row input{width:180px}
    .dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--text-muted);opacity:.5}
    .dot.on{background:var(--success);opacity:1}
  `]
})
export class NetworkComponent implements OnInit {
  private api = inject(ApiService);
  devices: NetworkDevice[] = [];
  scannedAt: string | null = null;
  scanning = false;
  editingMac: string | null = null;
  editValue = '';

  displayName(d: NetworkDevice): string {
    return d.label || d.hostname || (d.thisComputer ? 'This computer' : '—');
  }

  startEdit(d: NetworkDevice) {
    this.editingMac = d.mac || null;
    this.editValue = d.label || '';
  }
  cancelEdit() { this.editingMac = null; this.editValue = ''; }
  saveEdit(d: NetworkDevice) {
    if (!d.mac) return;
    this.api.setDeviceLabel(d.mac, this.editValue.trim()).subscribe(r => {
      this.devices = r.devices || [];
      this.editingMac = null;
      this.editValue = '';
    });
  }

  ngOnInit() {
    this.api.networkDevices().subscribe(r => {
      this.devices = r.devices || [];
      this.scannedAt = r.scannedAt || null;
      if (this.devices.length === 0) this.scan(); // auto-scan on first visit
    });
  }

  scan() {
    if (this.scanning) return;
    this.scanning = true;
    this.api.scanNetwork().subscribe({
      next: (r) => { this.devices = r.devices || []; this.scannedAt = r.scannedAt || null; this.scanning = false; },
      error: () => { this.scanning = false; }
    });
  }
}
