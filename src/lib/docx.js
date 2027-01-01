/* 生成 Word 文档（.docx），不用任何库：和 Excel 一样是装着 XML 的 zip。手机、WPS、Word 都能打开 */
import { esc, zip } from './xlsx.js';

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org', FONT = '<w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei" w:cs="Microsoft YaHei"/>', WIDE = 9600;
const run = (s, { size = 21, bold, color } = {}) => `<w:r><w:rPr>${FONT}${bold ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
const para = (s, o = {}) => `<w:p><w:pPr>${o.keep ? '<w:keepNext/>' : ''}<w:spacing w:before="${o.before || 0}" w:after="${o.after ?? 80}"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}</w:pPr>${run(s, o)}</w:p>`;
/** widths 是各列占几份；第一列靠左，其余靠右。第一行是表头，换页时重复。last：最后一行加粗 */
function table({ rows, widths, last }) {
  const all = widths.reduce((a, b) => a + b, 0), w = widths.map((n) => Math.round(n / all * WIDE)), edge = (k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="C9D8EE"/>`;
  const row = (r, i) => `<w:tr><w:trPr><w:cantSplit/>${i ? '' : '<w:tblHeader/>'}</w:trPr>${r.map((v, k) => `<w:tc><w:tcPr><w:tcW w:w="${w[k]}" w:type="dxa"/>${i ? '' : '<w:shd w:val="clear" w:color="auto" w:fill="DCEEFF"/>'}<w:vAlign w:val="center"/></w:tcPr>${para(v ?? '', { size: 19, bold: !i || (last && i === rows.length - 1), before: 50, after: 50, align: k ? 'right' : '' })}</w:tc>`).join('')}</w:tr>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${WIDE}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${w.map((n) => `<w:gridCol w:w="${n}"/>`).join('')}</w:tblGrid>${rows.map(row).join('')}</w:tbl>${para('', { size: 10 })}`;
}
/** blocks: [{ title } | { big, color } | { h } | { p } | { rows, widths, last }] */
export function docx(blocks) {
  const body = blocks.map((b) => (b.title ? para(b.title, { size: 40, bold: true, after: 60 }) : b.big ? para(b.big, { size: 56, bold: true, color: b.color, before: 80, after: 160 }) : b.h ? para(b.h, { size: 28, bold: true, before: 260, after: 120, keep: true }) : b.rows ? table(b) : para(b.p, { color: '5D6899' }))).join('');
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${X}<w:document xmlns:w="${NS}/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1100" w:right="1150" w:bottom="1100" w:left="1150" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ]);
}
