import PDFDocument from 'pdfkit';
import type { AnalysisReport } from './engine/types.js';

const GOLD = '#C8A24A';
const INK = '#101014';
const MUTED = '#6B6B75';
const GREEN = '#0F9D63';
const RED = '#C0392B';
const PURPLE = '#7C4DFF';
const BLUE = '#2D6CDF';

function price(value: number | null): string {
  return value == null ? 'Unavailable' : String(value);
}

function line(doc: PDFKit.PDFDocument, label: string, value: string, color = INK): void {
  doc.font('Helvetica-Bold').fillColor(MUTED).fontSize(9).text(label.toUpperCase(), { continued: false });
  doc.font('Helvetica').fillColor(color).fontSize(11).text(value || '—');
  doc.moveDown(0.35);
}

function heading(doc: PDFKit.PDFDocument, text: string): void {
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fillColor(GOLD).fontSize(12).text(text.toUpperCase());
  doc.moveTo(doc.x, doc.y + 2).lineTo(545, doc.y + 2).strokeColor('#E4DCC6').stroke();
  doc.moveDown(0.4);
}

function bullets(doc: PDFKit.PDFDocument, items: string[], color = INK): void {
  if (items.length === 0) {
    doc.font('Helvetica-Oblique').fillColor(MUTED).fontSize(10).text('None recorded.');
    doc.moveDown(0.3);
    return;
  }
  for (const item of items) {
    doc.font('Helvetica').fillColor(color).fontSize(10).text(`•  ${item}`, { indent: 4 });
  }
  doc.moveDown(0.3);
}

/** Renders a full analysis report as a downloadable PDF. */
export function buildReportPdf(report: AnalysisReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `${report.instrument} analysis` } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(0, 0, 595, 96).fill(INK);
    doc.font('Helvetica-Bold').fillColor(GOLD).fontSize(20).text('S&R INTELLIGENCE AI', 50, 32);
    doc
      .font('Helvetica')
      .fillColor('#FFFFFF')
      .fontSize(9)
      .text('MULTI-TIMEFRAME PRECISION. SMART MONEY INTELLIGENCE.', 50, 60);
    doc.fillColor('#FFFFFF').fontSize(9).text(new Date(report.generatedAt).toUTCString(), 50, 74);
    doc.y = 118;

    heading(doc, 'Scan summary');
    line(doc, 'Instrument', `${report.instrument}${report.broker ? ` · ${report.broker}` : ''}`);
    line(
      doc,
      'Market bias',
      `${report.setup.bias} · ${report.setup.signal}`,
      report.setup.bias === 'BULLISH' ? GREEN : report.setup.bias === 'BEARISH' ? RED : INK,
    );
    line(doc, 'Trend strength', `${report.setup.trendStrength}/100`);
    line(doc, 'Reference price', `${price(report.currentPrice)} (${report.priceSource.toLowerCase()} source)`);
    line(doc, 'Timeframe confluence', report.confluence.timeframes.join(' + ') || 'Unavailable');
    line(doc, 'AI confidence', `${report.setup.confidence.overall}/100 — not a statistical win probability`);

    heading(doc, 'Strong support');
    if (report.fusedSupport.length === 0) {
      doc.font('Helvetica-Oblique').fillColor(MUTED).fontSize(10).text('No valid support zone was detected.');
    } else {
      for (const zone of report.fusedSupport.slice(0, 3)) {
        doc
          .font('Helvetica-Bold')
          .fillColor(INK)
          .fontSize(10)
          .text(`${zone.label} · ${zone.lower} – ${zone.upper} (mid ${zone.mid})`);
        doc
          .font('Helvetica')
          .fillColor(MUTED)
          .fontSize(9)
          .text(
            `${zone.timeframes.join(' + ')} · strength ${zone.strength}/100 · ${zone.status} · ${zone.reactions} reactions`,
          );
        doc.moveDown(0.25);
      }
    }

    heading(doc, 'Strong resistance');
    if (report.fusedResistance.length === 0) {
      doc.font('Helvetica-Oblique').fillColor(MUTED).fontSize(10).text('No valid resistance zone was detected.');
    } else {
      for (const zone of report.fusedResistance.slice(0, 3)) {
        doc
          .font('Helvetica-Bold')
          .fillColor(INK)
          .fontSize(10)
          .text(`${zone.label} · ${zone.lower} – ${zone.upper} (mid ${zone.mid})`);
        doc
          .font('Helvetica')
          .fillColor(MUTED)
          .fontSize(9)
          .text(
            `${zone.timeframes.join(' + ')} · strength ${zone.strength}/100 · ${zone.status} · ${zone.reactions} reactions`,
          );
        doc.moveDown(0.25);
      }
    }

    heading(doc, 'Smart money analysis');
    const confirmations = report.smc.confirmations.map((event) => `${event.label}${event.price != null ? ` @ ${event.price}` : ''}`);
    bullets(doc, confirmations.length > 0 ? confirmations : ['No SMC confirmation met the evidence threshold.'], PURPLE);
    if (report.smc.notes.length > 0) bullets(doc, report.smc.notes, MUTED);

    heading(doc, 'Trade setup');
    line(doc, 'Direction', report.setup.signal, report.setup.direction === 'BUY' ? GREEN : report.setup.direction === 'SELL' ? RED : INK);
    line(doc, 'Entry', report.setup.entry != null ? `${price(report.setup.entry)} (${report.setup.entryNote})` : 'Unavailable');
    line(doc, 'Stop loss', price(report.setup.stopLoss));
    line(doc, 'TP1', price(report.setup.tp1));
    line(doc, 'TP2', price(report.setup.tp2));
    line(doc, 'TP3', price(report.setup.tp3));
    line(doc, 'Risk-to-reward', report.setup.riskReward != null ? `${report.setup.riskReward.toFixed(2)} : 1` : 'Unavailable');
    line(doc, 'Target availability', report.setup.targetNote, BLUE);

    heading(doc, 'Confidence factors');
    line(doc, 'Trend', `${report.setup.confidence.trend}/100`);
    line(doc, 'Support / resistance', `${report.setup.confidence.supportResistance}/100`);
    line(doc, 'Timeframe alignment', `${report.setup.confidence.timeframeAlignment}/100`);
    line(doc, 'SMC confirmation', `${report.setup.confidence.smc}/100`);
    line(doc, 'Liquidity confirmation', `${report.setup.confidence.liquidity}/100`);
    bullets(doc, report.setup.factors);

    heading(doc, 'Reason for setup');
    doc.font('Helvetica').fillColor(INK).fontSize(10).text(report.setup.reason || 'No setup reason available.');
    doc.moveDown(0.4);

    heading(doc, 'Invalidation');
    bullets(doc, report.setup.invalidation, RED);

    heading(doc, 'Evidence and limitations');
    bullets(doc, [...report.dataSources.map((source) => `${source.label} [${source.kind}]`), ...report.observations], INK);
    if (report.warnings.length > 0) bullets(doc, report.warnings, RED);
    if (report.unavailable.length > 0) bullets(doc, report.unavailable, MUTED);

    doc.moveDown(0.8);
    doc
      .font('Helvetica-Oblique')
      .fillColor(MUTED)
      .fontSize(8)
      .text(report.disclaimer, { align: 'left' });
    doc.font('Helvetica').fillColor(MUTED).fontSize(8).text(`Engine ${report.engineVersion} · Report ${report.id}`);

    doc.end();
  });
}
