/* Studio-port teszt: GÉP PANEL + toast + RH_KB + Kickstart/TURBO a forrásokban és a HTML-ben */
const fs = require('fs'), assert = require('assert');
const root = __dirname + '/../..';
const html = fs.readFileSync(root + '/RETROHUB.html', 'utf8');
const boot = fs.readFileSync(__dirname + '/boot9.js', 'utf8');
const cores = fs.readFileSync(__dirname + '/cores8.js', 'utf8');
const css = fs.readFileSync(__dirname + '/add_css.css', 'utf8');
let n = 0;
for (const s of ['GÉP PANEL', 'rh-pw', 'rh-statusline', 'rh-sw-ks', 'rh-sw-turbo', 'RH_KB', 'rh-toast', 'RH_PANEL', 'rh-core', 'rh-ami-leds', "localStorage.setItem('rh-kb'"]) {
  assert.ok(boot.includes(s), 'boot9 hiány: ' + s); assert.ok(html.includes(s), 'HTML hiány: ' + s); n += 2;
}
for (const s of ['setKS', 'setTurbo', 'rh-amiga-ks', 'rh-amiga-turbo', 'cfg.floppy.speed = this.turbo ? 0 : 100', "this.ksSel === '31'"]) {
  assert.ok(cores.includes(s), 'cores8 hiány: ' + s); assert.ok(html.includes(s), 'HTML hiány: ' + s); n += 2;
}
for (const s of ['#rh-panel', '#rh-toast', '.rh-swrow', '#rh-tools .rh-cube']) {
  assert.ok(css.includes(s), 'css hiány: ' + s); assert.ok(html.includes(s), 'HTML css hiány: ' + s); n += 2;
}
assert.ok(html.includes('<title>RETROHUB v9.4.29'), 'verzióbélyeg'); n++;
console.log('teszt-studio-panel: ' + n + ' ellenőrzés OK');
