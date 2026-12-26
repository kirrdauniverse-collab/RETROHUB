(function () {
  'use strict';

  class C128Family extends C64Family {
    constructor() {
      super('c64');
      this.mem = new Uint8Array(0x20000);
      this.ioMem = new Uint8Array(0x1000);
      this.profile = Object.assign({}, this.profile, {
        name: 'Commodore 128', ramSize: 0x20000
      });
      this.mode = 'c64-compatible';
      this.mmu = new Uint8Array(16);
      this.vdcRegs = new Uint8Array(16);
      this.vdcAddress = 0;
      this.vdcMemoryAddress = 0;
      this.vdcMemory = new Uint8Array(0x4000);
      this.nativeSegments = [];
      this.nativeRomLoaded = false;
      this.ioEnabled = true;
      this.fast = false;
      this.frameCycles = 19656;
    }

    loadRoms(roms) {
      this.mode = 'c64-compatible';
      this.nativeRomLoaded = false;
      this.nativeSegments = [];
      this.fast = false;
      this.frameCycles = 19656;
      this.ioEnabled = true;
      super.loadRoms(roms);
    }

    setMode(mode) {
      const value = String(mode || '').toLowerCase();
      if (value === 'c64' || value === 'c64-compatible' || value === 'compat') {
        this.mode = 'c64-compatible';
        this.fast = false;
        this.frameCycles = 19656;
        this.ioEnabled = true;
      } else if (value === 'native' || value === 'native-c128' || value === 'c128') {
        this.mode = 'native';
      } else {
        throw new Error('Ismeretlen C128 mód: ' + mode);
      }
      this.reset();
    }

    loadNativeRoms(segments) {
      const list = Array.isArray(segments) ? segments : segments && segments.segments;
      if (!Array.isArray(list) || !list.length)
        throw new Error('A natív C128 ROM-térkép explicit szegmenslistát igényel.');
      const mapped = list.map(function (s) {
        const start = Number(s.start != null ? s.start : s.address);
        const data = s.data instanceof Uint8Array ? s.data : new Uint8Array(s.data || []);
        const end = s.end != null ? Number(s.end) : start + data.length;
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 0x10000 || end <= start)
          throw new Error('Érvénytelen C128 ROM-szegmens: ' + (s.name || start));
        if (data.length !== end - start)
          throw new Error('A C128 ROM-szegmens mérete nem egyezik: ' + (s.name || start));
        return { name: String(s.name || 'ROM'), start: start, end: end, data: data };
      });
      this.nativeSegments = mapped;
      this.nativeRomLoaded = true;
      this.mode = 'native';
      this.ioEnabled = false;
      this.reset();
      return mapped.length + ' natív C128 ROM-szegmens betöltve; natív boot még nem bizonyított.';
    }

    reset() {
      if (this.mode === 'native') {
        this.cpu.reset();
        this.ioPort = 0xFF & ~0x04;
        this.ddr = 0x07;
      } else {
        super.reset();
      }
    }

    segmentAt(a) {
      for (let i = 0; i < this.nativeSegments.length; i++) {
        const s = this.nativeSegments[i];
        if (a >= s.start && a < s.end) return s;
      }
      return null;
    }

    bankFor(a) {
      const window = a >> 14;
      if (window === 0) return this.mmu[0] & 7;
      if (window === 1) return (this.mmu[0] >> 3) & 7;
      if (window === 2) return this.mmu[1] & 7;
      return (this.mmu[1] >> 3) & 7;
    }

    physicalAddress(a) {
      return this.bankFor(a) * 0x4000 + (a & 0x3FFF);
    }

    readRam(a) { return this.mem[this.physicalAddress(a)]; }
    writeRam(a, v) { this.mem[this.physicalAddress(a)] = v & 0xFF; }

    readIo(a) { return this.ioMem[a - 0xD000] & 0xFF; }
    writeIo(a, v) {
      this.ioMem[a - 0xD000] = v & 0xFF;
      if (a === 0xD020) this.border = v & 0x0F;
    }

    vdcRead() { return this.vdcRegs[this.vdcAddress & 15]; }
    vdcWrite(v) {
      const r = this.vdcAddress & 15;
      this.vdcRegs[r] = v & 0xFF;
      if (r === 10) this.vdcMemoryAddress = ((v & 15) << 8) | (this.vdcMemoryAddress & 0xFF);
      if (r === 11) this.vdcMemoryAddress = (this.vdcMemoryAddress & 0xF00) | v;
    }

    readMem(a) {
      a &= 0xFFFF;
      if (this.mode !== 'native') return super.readMem(a);
      if (a === 0 || a === 1) return super.readMem(a);
      if (a >= 0xDF00 && a <= 0xDF0F) return this.mmu[a - 0xDF00];
      if (a === 0xD600) return this.vdcAddress;
      if (a === 0xD601) return this.vdcRead();
      if (a >= 0xD000 && a < 0xE000 && this.ioEnabled) return this.readIo(a);
      const segment = this.segmentAt(a);
      if (segment) return segment.data[a - segment.start];
      if (a >= 0xD000 && a < 0xE000) return this.readIo(a);
      return this.readRam(a);
    }

    writeMem(a, v) {
      a &= 0xFFFF; v &= 0xFF;
      if (this.mode !== 'native') { super.writeMem(a, v); return; }
      if (a === 0 || a === 1) { super.writeMem(a, v); return; }
      if (a >= 0xDF00 && a <= 0xDF0F) {
        this.mmu[a - 0xDF00] = v;
        if (a === 0xDF02) this.ioEnabled = !!(v & 1);
        if (a === 0xDF06) {
          this.fast = !!(v & 1);
          this.frameCycles = this.fast ? 39312 : 19656;
        }
        return;
      }
      if (a === 0xD600) { this.vdcAddress = v; return; }
      if (a === 0xD601) { this.vdcWrite(v); return; }
      if (a >= 0xD000 && a < 0xE000 && this.ioEnabled) { this.writeIo(a, v); return; }
      if (this.segmentAt(a)) return;
      if (a >= 0xD000 && a < 0xE000) { this.writeIo(a, v); return; }
      this.writeRam(a, v);
    }

    portIn(p) {
      p &= 0xFFFF;
      if (this.mode === 'native' && p >= 0xD000 && p < 0xE000) {
        if (p === 0xDC01) {
          const sel = ~this.ioMem[0xDC00 - 0xD000] & 0xFF;
          let value = 0xFF;
          for (let r = 0; r < 8; r++) if (sel & (1 << r)) value &= this.kb[r];
          return value;
        }
        return this.readIo(p);
      }
      return super.portIn(p);
    }

    portOut(p, v) {
      p &= 0xFFFF; v &= 0xFF;
      if (this.mode === 'native' && p >= 0xD000 && p < 0xE000) {
        this.writeIo(p, v);
        return;
      }
      super.portOut(p, v);
    }

    render(rgba) {
      if (this.mode !== 'native') { super.render(rgba); return; }
      const W = 320, H = 200;
      const bg = C64_COLORS[this.border & 15] || C64_COLORS[0];
      for (let i = 0; i < W * H; i++) {
        const o = i * 4;
        rgba[o] = bg[0]; rgba[o + 1] = bg[1]; rgba[o + 2] = bg[2]; rgba[o + 3] = 255;
      }
      for (let row = 0; row < 25; row++) {
        for (let col = 0; col < 40; col++) {
          const addr = 0x0400 + row * 40 + col;
          const code = this.readMem(addr);
          const color = this.readMem(0xD800 + row * 40 + col) & 15;
          const fg = C64_COLORS[color] || C64_COLORS[1];
          const off = (code & 0x7F) * 8 + (code & 0x80 ? 0x400 : 0);
          for (let y = 0; y < 8; y++) {
            const bits = this.romChar ? (this.romChar[off + y] || 0) : 0;
            for (let x = 0; x < 8; x++) {
              if (!((bits >> (7 - x)) & 1)) continue;
              const px = col * 8 + x, py = row * 8 + y;
              const o = (py * W + px) * 4;
              rgba[o] = fg[0]; rgba[o + 1] = fg[1]; rgba[o + 2] = fg[2]; rgba[o + 3] = 255;
            }
          }
        }
      }
    }
  }

  function d64SectorCount(track) {
    if (track <= 17) return 21;
    if (track <= 24) return 19;
    if (track <= 30) return 18;
    return 17;
  }

  function d64Offsets() {
    const offsets = [0];
    let total = 0;
    for (let track = 1; track <= 35; track++) {
      offsets[track] = total;
      total += d64SectorCount(track) * 256;
    }
    return offsets;
  }

  function readD64Prg(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input || []);
    const expected = d64Offsets()[35] + d64SectorCount(35) * 256;
    if (u8.length !== expected) throw new Error('A D64 mérete nem 35 tracks-os lemezkép (' + u8.length + ' bájt).');
    const offsets = d64Offsets();
    function sector(track, index) {
      if (track < 1 || track > 35 || index < 0 || index >= d64SectorCount(track)) return null;
      const start = offsets[track] + index * 256;
      return u8.subarray(start, start + 256);
    }
    let dirTrack = 18, dirSector = 1, guard = 0;
    while (dirTrack && guard++ < 64) {
      const dir = sector(dirTrack, dirSector);
      if (!dir) break;
      for (let entry = 0; entry < 8; entry++) {
        const p = entry * 32;
        const type = dir[p + 2];
        if ((type & 7) !== 2) continue;
        let track = dir[p + 3], index = dir[p + 4], chunks = [], steps = 0;
        while (track && steps++ < 65535) {
          const s = sector(track, index);
          if (!s) throw new Error('Hibás D64 fájllánc.');
          chunks.push(s.subarray(2));
          track = s[0]; index = s[1];
        }
        let length = 0;
        chunks.forEach(c => { length += c.length; });
        const data = new Uint8Array(length);
        let at = 0;
        chunks.forEach(c => { data.set(c, at); at += c.length; });
        let name = '';
        for (let i = 5; i < 21; i++) {
          const c = dir[p + i];
          if (c === 0 || c === 65) break;
          name += String.fromCharCode(c >= 65 && c <= 90 ? c + 32 : c);
        }
        return { name: name || 'LEMEZ.PRG', data: data };
      }
      dirTrack = dir[0]; dirSector = dir[1];
    }
    throw new Error('A D64 lemezen nincs PRG fájl.');
  }

  window.C128Family = C128Family;
  window.RHC128D64 = { readPrg: readD64Prg };
})();
