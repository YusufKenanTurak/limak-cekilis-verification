'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const excel = require('./excel-list');

const rows = [
  ['İsim', 'Soyisim', 'Şirket'],
  ['Ece', 'Yılmaz', 'Limak'],
  ['Mert', 'Kaya', 'Nova'],
  ['', '', '']
];

test('Yazılan Excel aynı kişileri geri okur', async () => {
  const bytes = excel.xlsxBytes('Katılımcılar', rows);
  const table = await excel.readXlsx(bytes);
  const people = excel.peopleFromRows(table);
  assert.deepEqual(people.map(person => person.name), ['Ece Yılmaz', 'Mert Kaya']);
  const fromName = await excel.readRosterFile('liste.xlsx', bytes);
  assert.equal(fromName.length, 2);
});

test('CSV noktalı virgül, virgül ve tırnak okur', () => {
  const people = excel.peopleFromRows(excel.readCsv('İsim;Soyisim;Şirket\nAyşe;Yılmaz;"Örnek ""A.Ş."""\n'));
  assert.equal(people[0].company, 'Örnek "A.Ş."');
  const comma = excel.peopleFromRows(excel.readCsv('Ad,Soyad,Sirket\nCan,Aksoy,Nova\n'));
  assert.equal(comma[0].name, 'Can Aksoy');
});

test('Başlık, eksik hücre ve boş dosya reddedilir', () => {
  assert.throws(() => excel.peopleFromRows([['Ad', 'Soyad'], ['Can', 'Aksoy']]), /başlık/);
  assert.throws(() => excel.peopleFromRows([['İsim', 'Soyisim', 'Şirket'], ['Can', '', 'Nova']]), /2\. satır/);
  assert.equal(excel.peopleFromRows([['İsim', 'Soyisim', 'Şirket']]).length, 0);
});

test('Eski xls reddedilir, csv dosyası okunur', async () => {
  await assert.rejects(() => excel.readRosterFile('eski.xls', new Uint8Array()), /xls/);
  const people = await excel.readRosterFile('kisi.csv', new TextEncoder().encode('İsim,Soyisim,Şirket\nEce,Yılmaz,Limak\n'));
  assert.equal(people[0].company, 'Limak');
  await assert.rejects(() => excel.readRosterFile('bos.csv', new TextEncoder().encode('İsim,Soyisim,Şirket\n')), /bulunamadı/);
});

test('Paylaşılan dizeli ve sıkıştırılmış Excel okunur', async () => {
  const shared = excel.zipStore([
    ['xl/sharedStrings.xml', '<sst><si><t>İsim</t></si><si><t>Soyisim</t></si><si><t>Şirket</t></si><si><t>Ece</t></si><si><r><t>Yıl</t><t>maz</t></r></si><si><t>Limak</t></si></sst>'],
    ['xl/workbook.xml', '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c></row></sheetData></worksheet>']
  ]);
  const people = excel.peopleFromRows(await excel.readXlsx(shared));
  assert.equal(people[0].name, 'Ece Yılmaz');
  const compressed = await deflateZip(shared);
  const again = excel.peopleFromRows(await excel.readXlsx(compressed));
  assert.equal(again[0].company, 'Limak');
});

test('Windows-1254 csv Türkçe harfi korur', () => {
  const bytes = Uint8Array.from([
    0xdd, 0x73, 0x69, 0x6d, 0x3b, 0x53, 0x6f, 0x79, 0x69, 0x73, 0x69, 0x6d, 0x3b, 0xde, 0x69, 0x72, 0x6b, 0x65, 0x74, 0x0a,
    0x45, 0x63, 0x65, 0x3b, 0x59, 0xfd, 0x6c, 0x6d, 0x61, 0x7a, 0x3b, 0x4c, 0x69, 0x6d, 0x61, 0x6b
  ]);
  const text = excel.decodeText(bytes);
  const people = excel.peopleFromRows(excel.readCsv(text));
  assert.equal(people[0].name, 'Ece Yılmaz');
  assert.equal(people[0].company, 'Limak');
});

async function deflateZip(stored) {
  const view = new DataView(stored.buffer, stored.byteOffset, stored.byteLength);
  let end = -1;
  for (let i = stored.byteLength - 22; i >= 0; i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  const count = view.getUint16(end + 10, true);
  let pointer = view.getUint32(end + 16, true);
  const locals = [];
  const central = [];
  let offset = 0;
  for (let index = 0; index < count; index++) {
    const method = view.getUint16(pointer + 10, true);
    const size = view.getUint32(pointer + 20, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const localAt = view.getUint32(pointer + 42, true);
    const name = stored.subarray(pointer + 46, pointer + 46 + nameLength);
    const localNameLength = view.getUint16(localAt + 26, true);
    const localExtra = view.getUint16(localAt + 28, true);
    const dataStart = localAt + 30 + localNameLength + localExtra;
    const data = stored.subarray(dataStart, dataStart + size);
    assert.equal(method, 0);
    const compressed = await deflateRaw(data);
    const crc = view.getUint32(pointer + 16, true);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 8, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, compressed.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    locals.push(new Uint8Array(local.buffer), name, compressed);
    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 20, true);
    header.setUint16(8, 0x0800, true);
    header.setUint16(10, 8, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, compressed.length, true);
    header.setUint32(24, data.length, true);
    header.setUint16(28, name.length, true);
    header.setUint32(42, offset, true);
    central.push(new Uint8Array(header.buffer), name);
    offset += 30 + name.length + compressed.length;
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  const directory = concat(central);
  const ending = new DataView(new ArrayBuffer(22));
  ending.setUint32(0, 0x06054b50, true);
  ending.setUint16(8, count, true);
  ending.setUint16(10, count, true);
  ending.setUint32(12, directory.length, true);
  ending.setUint32(16, offset, true);
  return concat([...locals, directory, new Uint8Array(ending.buffer)]);
}

async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
