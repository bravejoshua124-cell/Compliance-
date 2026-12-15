import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { parseNumericValue, parseUraHtmlString } from '../src/engine/uraHtmlParser.ts';
import { buildExcelWorkbookBuffer } from '../src/engine/excelExporter.ts';

class NodeLike {
  constructor(tagName, attrs = {}, text = '') {
    this.tagName = tagName.toUpperCase(); this.attrs = attrs; this.parentElement = null;
    this.children = []; this.ownText = text;
    this.classList = { contains: (name) => (this.attrs.class || '').split(/\s+/).includes(name) };
  }
  get id() { return this.attrs.id || ''; }
  get name() { return this.attrs.name || ''; }
  get type() { return (this.attrs.type || '').toLowerCase(); }
  get value() { return this.attrs.value || ''; }
  get checked() { return Object.hasOwn(this.attrs, 'checked'); }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  getAttribute(name) { return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null; }
  hasAttribute(name) { return Object.hasOwn(this.attrs, name); }
  append(child) { child.parentElement = this; this.children.push(child); }
  closest(selector) { let n = this; while (n) { if (matches(n, selector)) return n; n = n.parentElement; } return null; }
  querySelectorAll(selector) {
    const found = [];
    const visit = (n) => { for (const c of n.children) { if (matches(c, selector)) found.push(c); visit(c); } };
    visit(this); return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
function matches(node, selector) {
  return selector.split(',').some((part) => {
    const s = part.trim(), tag = s.match(/^[a-zA-Z][\w-]*/)?.[0];
    if (tag && node.tagName !== tag.toUpperCase()) return false;
    for (const m of s.matchAll(/\[([^\]=^]+)(\^=|=)?(?:"([^"]*)"|'([^']*)')?\]/g)) {
      const key=m[1], op=m[2], expected=m[3] ?? m[4] ?? '', actual=node.getAttribute(key);
      if (op === '=' && actual !== expected) return false;
      if (op === '^=' && !(actual || '').startsWith(expected)) return false;
      if (!op && actual === null) return false;
    }
    for (const m of s.matchAll(/:not\(\[([^\]=]+)(?:="([^"]*)")?\]\)/g)) {
      const actual=node.getAttribute(m[1]);
      if (m[2] === undefined ? actual !== null : actual === m[2]) return false;
    }
    return true;
  });
}
class FixtureDocument extends NodeLike {
  constructor(html) {
    super('#document'); this.title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
    const stack=[this], voidTags=new Set(['input','br','img','meta','link','hr']);
    for (const token of html.matchAll(/<\/?([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g)) {
      if (token[3]) { if (token[3].trim()) stack.at(-1).append(new NodeLike('#text',{},token[3].trim())); continue; }
      const raw=token[0], tag=token[1].toLowerCase();
      if (raw.startsWith('</')) { for(let i=stack.length-1;i>0;i--){if(stack[i].tagName===tag.toUpperCase()){stack.length=i;break;}} continue; }
      const attrs={};
      for(const a of token[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()]=a[2]??a[3]??a[4]??'';
      const node=new NodeLike(tag,attrs); stack.at(-1).append(node);
      if(!voidTags.has(tag)&&!raw.endsWith('/>')) stack.push(node);
    }
  }
  getElementById(id) { return this.querySelectorAll('[id="' + id + '"]')[0] || null; }
}
function fixtureParser() { return { parseFromString: (html) => new FixtureDocument(html) }; }
globalThis.CSS ||= { escape: (value) => value };
function input(id, value, type='text', name=id) {
  return '<tr><td>' + id + '</td><td><input id="' + id + '" name="' + name + '" type="' + type + '" value="' + value + '"></td></tr>';
}
const fixtureHtml = '<!doctype html><html><head><title>Synthetic URA Income Tax Return</title></head><body>' +
'<h2>INCOME TAX RETURN FOR YEAR ENDED 30 JUNE 2025</h2><table>' +
'<tr><td>Legal Name of Taxpayer</td><td><strong>SYNTHETIC TEST ENTITY</strong></td></tr>' +
'<tr><td>Taxpayer Identification Number</td><td><strong>SYNTHETIC-TIN</strong></td></tr>' +
input('taxPayerStatus','Company') + input('rtnFrmDatePr','01/07/2024') + input('rtnToDatePr','30/06/2025') +
input('returnTypeOriginal','on','radio') + input('profitLossBeforeTax','100000') + input('totAmtAdded','10000') +
input('totDeduct','20000') + input('adjDepreciateCapitl','90000') + input('chrgIncmTaxAsetBusiness','90000') +
input('compuTaxLiaAggregateTaxLia','27000') + input('compuTaxLiaTotProvTax','1000') + input('schWthdGrossTax','2000') +
input('compuTaxLiaTotTaxPaid','3000') + input('incomeTaxPayableNewlyAdded','24000') +
input('wdvValBegOfYear40','100000') + input('addDurInitAllow40','0') + input('dispDurYear40','0') +
input('netAmntFullRate40','100000') + input('depForYearIncm40','40000') + input('wdvAtEndYear40','60000') +
'</table><h3>Schedule 1: Computation of Chargeable Income</h3><h3>Schedule 2: Wear and Tear</h3>' +
'<h3>Section C: Tax Liability</h3><h3>Section H: Tax Credits</h3></body></html>';

test('browser-style HTML parser extracts metadata, source IDs and schedule values', () => {
  const parsed=parseUraHtmlString(fixtureHtml,'synthetic-return.html',fixtureHtml.length,fixtureParser());
  assert.equal(parsed.metadata.taxpayerName,'SYNTHETIC TEST ENTITY');
  assert.equal(parsed.metadata.tin,'SYNTHETIC-TIN');
  assert.equal(parsed.metadata.periodFrom,'01/07/2024');
  assert.equal(parsed.metadata.periodTo,'30/06/2025');
  assert.equal(parsed.metadata.financialYear,'2024/25');
  assert.equal(parsed.sectionAvailability.taxComputation,true);
  assert.equal(parsed.sectionAvailability.wearAndTear,true);
  assert.equal(parsed.fields.profitLossBeforeTax.value,100000);
  assert.equal(parsed.fields.schWthdGrossTax.value,2000);
  assert.equal(parsed.wearAndTearClasses.find(r=>r.classKey==='40').wearAndTearAllowance.value,40000);
  assert.ok(parsed.sourceMapping.some(r=>r.sourceId==='profitLossBeforeTax'));
  assert.equal(parsed.fields.profitLossBeforeTax.sourceFile,'synthetic-return.html');
});

test('URA dynamic schedules decode hidden row payloads and TD-based column headings', () => {
  const schedule = '<table id="plantMachineryTbl">' +
    '<tr><td rowspan="2">S.No.</td><td rowspan="2">Item(A)</td><td rowspan="2">Item Description(B)</td><td rowspan="2">Date of first use(C)</td><td rowspan="2">Location(D)</td><td rowspan="2">Area(E)</td><td rowspan="2">Cost(F)</td><td rowspan="2">Auto Calculate(G)</td><td rowspan="2">Initial allowance(H)</td><td colspan="4">Qualifying expenditure for Depreciation</td></tr>' +
    '<tr><td>Class I</td><td>Class II</td><td>Class III</td><td>Class IV</td></tr>' +
    '<tr><td>1</td><td>PLANT AND MACHINERY USED IN FARMING, MANUFACTURING OR MINING.</td><td>Test machine</td><td>08/09/2023</td><td>Outside a radius of 50km from Kampala</td><td>Mbarara</td><td>1,250,000.00</td><td>N</td><td>0.00</td><td>0.00</td><td>1,250,000.00</td><td>0.00</td><td>0.00</td>' +
    '<input type="hidden" id="id_plantMachineryTbl_1" name="plantMachineryTbl_1" value="plantMachItem****PMFARM@@plantMachItemDesc****Test machine@@plantMachDateOfFirstUse****08/09/2023@@plantMachLocation****OUT50KMP@@plantMachArea****Mbarara@@plantMachCost****1,250,000.00@@"></tr>' +
    '</table>';
  const html = fixtureHtml.replace('</body></html>', '<h3>Schedule 2: Wear and Tear</h3>' + schedule + '</body></html>');
  const parsed = parseUraHtmlString(html, 'serialized-schedule.html', html.length, fixtureParser());
  const table = parsed.wearAndTearSubSchedules.find((item) => item.tableId === 'plantMachineryTbl');
  assert.ok(table);
  assert.equal(table.headers[0], 'S.No.');
  assert.equal(table.headers[2], 'Item Description(B)');
  assert.equal(table.headers[10], 'Qualifying expenditure for Depreciation - Class II');
  assert.equal(table.hasRows, true);
  assert.equal(table.rows[0]['Item Description(B)'], 'Test machine');
  assert.equal(table.rows[0]['Qualifying expenditure for Depreciation - Class II'], '1,250,000.00');
  assert.equal(table.sourceRows?.[0].sourceId, 'id_plantMachineryTbl_1');
  assert.equal(table.sourceRows?.[0].fields.plantMachCost, '1,250,000.00');
  assert.equal(table.sourceRows?.[0].fields.plantMachLocation, 'OUT50KMP');
});

test('Excel export contains 11 standard sheets and optional audit trail sheets', async () => {
  const parsed=parseUraHtmlString(fixtureHtml,'synthetic-return.html',fixtureHtml.length,fixtureParser());
  const workspace={id:'synthetic-workspace',tin:'SYNTHETIC-TIN',name:'SYNTHETIC TEST ENTITY',
    tradeName:'',entityType:'Company',returns:[parsed],riskReviews:{},continuityNotes:{}};
  const bytes=await buildExcelWorkbookBuffer(workspace,{includeTechnicalAuditTrail:true,includeTinInHeaders:false});
  const wb=new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(bytes));
  const standard=['Cover and Summary','Statement of Cash Flows','Statement of Changes in Equity',
    'Comparative Balance Sheet','Comparative Profit and Loss','Tax Computation','Wear and Tear','Other Expenses',
    'Opening-Closing Balance Checks','Reconciliation Checks','Tax Risk Indicators'];
  for(const name of standard) assert.ok(wb.getWorksheet(name),'missing standard sheet: '+name);
  assert.ok(wb.getWorksheet('Taxpayer Metadata'));
  const source=wb.getWorksheet('Source Field Mapping');
  assert.ok(source); assert.ok(source.rowCount>1,'source mapping should contain extracted fields');
  assert.equal(wb.worksheets.length,13);
});

test('parser maps a template-version field by a unique visible label', () => {
  const original = input('profitLossBeforeTax', '100000');
  const alternate = '<tr><td>Profit / (Loss) Before Tax (per Accounts)</td><td><input id="profitBeforeTaxVariant" name="profitBeforeTaxVariant" type="text" value="(125,000)"></td></tr>';
  const parsed = parseUraHtmlString(
    fixtureHtml.replace(original, alternate),
    'variant-return.html',
    fixtureHtml.length,
    fixtureParser()
  );
  assert.equal(parsed.fields.profitLossBeforeTax.value, -125000);
  assert.equal(parsed.fields.profitLossBeforeTax.sourceId, 'profitBeforeTaxVariant');
});

test('numeric extraction supports accounting negatives and UGX formatting without converting dashes to zero', () => {
  assert.equal(parseNumericValue('(1,234,567.89)').value, -1234567.89);
  assert.equal(parseNumericValue('UGX 2,500/-').value, 2500);
  assert.equal(parseNumericValue('UGX: 1,250,000').value, 1250000);
  assert.equal(parseNumericValue('1,250,000 UGX').value, 1250000);
  assert.equal(parseNumericValue('UShs 3,000/-').value, 3000);
  assert.equal(parseNumericValue('−750').value, -750);
  assert.equal(parseNumericValue('-').value, null);
  assert.equal(parseNumericValue('').status, 'blank');
});

test('parser reports unmatched and blank fields as extraction warnings', () => {
  const html = fixtureHtml.replace(input('profitLossBeforeTax', '100000'), input('profitLossBeforeTax', ''));
  const parsed = parseUraHtmlString(html, 'blank-return.html', html.length, fixtureParser());
  assert.ok(parsed.extractionWarnings.some((warning) => warning.includes('blank values')));
});
