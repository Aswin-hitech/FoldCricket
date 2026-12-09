/**
 * Pure client-side vector PDF generator for the Match Scorecard & Charts.
 * Produces a valid multi-page PDF 1.4 document with zero external dependencies
 * so players can download crisp tables + Score vs Overs + Manhattan charts.
 */

import type { MatchScorecard, TeamScorecard } from './scorecard'
import type { MatchChartData } from './matchCharts'

const PAGE_W = 595.28 // A4 width in pt
const PAGE_H = 841.89 // A4 height in pt
const MARGIN = 40
const CONTENT_W = PAGE_W - MARGIN * 2

function safeText(input: string): string {
  return String(input || '')
    .replace(/[—–]/g, '-')
    .replace(/×/g, 'x')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function truncate(input: string, maxLen: number): string {
  const clean = safeText(input).trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(1, maxLen - 3))}...`
}

class PdfPage {
  private ops: string[] = []

  setFill(r: number, g: number, b: number) {
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`)
  }

  setStroke(r: number, g: number, b: number) {
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`)
  }

  setLineWidth(w: number) {
    this.ops.push(`${w.toFixed(2)} w`)
  }

  setDash(pattern: string) {
    this.ops.push(`[${pattern}] 0 d`)
  }

  clearDash() {
    this.ops.push('[] 0 d')
  }

  rect(x: number, y: number, w: number, h: number, fill = true, stroke = false) {
    this.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`)
    if (fill && stroke) this.ops.push('B')
    else if (fill) this.ops.push('f')
    else if (stroke) this.ops.push('S')
  }

  line(x1: number, y1: number, x2: number, y2: number) {
    this.ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`)
  }

  polyline(points: Array<{ x: number; y: number }>) {
    if (points.length < 2) return
    const cmds = points.map(
      (p, i) => `${p.x.toFixed(2)} ${p.y.toFixed(2)} ${i === 0 ? 'm' : 'l'}`,
    )
    this.ops.push(`${cmds.join(' ')} S`)
  }

  circle(cx: number, cy: number, r: number, fill = true, stroke = false) {
    const k = 0.5522847498 * r
    this.ops.push(
      `${(cx + r).toFixed(2)} ${cy.toFixed(2)} m ` +
        `${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c ` +
        `${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c ` +
        `${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c ` +
        `${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c`,
    )
    if (fill && stroke) this.ops.push('B')
    else if (fill) this.ops.push('f')
    else if (stroke) this.ops.push('S')
  }

  text(
    str: string,
    x: number,
    y: number,
    size = 10,
    bold = false,
    align: 'left' | 'right' | 'center' = 'left',
  ) {
    const escaped = safeText(str)
    const font = bold ? 'F2' : 'F1'
    const approxWidth = escaped.length * size * (bold ? 0.54 : 0.5)
    let drawX = x
    if (align === 'right') drawX = x - approxWidth
    else if (align === 'center') drawX = x - approxWidth / 2
    this.ops.push(`BT /${font} ${size.toFixed(1)} Tf ${drawX.toFixed(2)} ${y.toFixed(2)} Td (${escaped}) Tj ET`)
  }

  stream(): string {
    return this.ops.join('\n')
  }
}

function niceCeiling(rawMax: number): number {
  const safe = Math.max(6, rawMax)
  const step = safe <= 12 ? 2 : safe <= 30 ? 5 : safe <= 60 ? 10 : 20
  return Math.ceil(safe / step) * step
}

function drawTeamSection(page: PdfPage, team: TeamScorecard, startY: number, isWinner: boolean): number {
  let y = startY

  // Team Header Strip
  const isA = team.team === 'A'
  page.setFill(isA ? 0.92 : 0.99, isA ? 0.96 : 0.94, isA ? 1.0 : 0.9)
  page.setStroke(isA ? 0.23 : 0.97, isA ? 0.51 : 0.45, isA ? 0.96 : 0.09)
  page.setLineWidth(1)
  page.rect(MARGIN, y - 24, CONTENT_W, 24, true, true)

  page.setFill(0.06, 0.09, 0.16)
  page.text(
    `${truncate(team.name, 30)}${isWinner ? ' [WINNER]' : ''}`,
    MARGIN + 10,
    y - 16,
    11,
    true,
  )
  page.text(
    `${team.runs}/${team.wickets} (${team.overs} ov, RR ${team.runRate})`,
    PAGE_W - MARGIN - 10,
    y - 16,
    11,
    true,
    'right',
  )
  y -= 32

  // Batting Table Header
  const colX = {
    name: MARGIN + 8,
    r: MARGIN + 225,
    b: MARGIN + 265,
    f4: MARGIN + 305,
    s6: MARGIN + 345,
    sr: MARGIN + 400,
    status: PAGE_W - MARGIN - 8,
  }
  page.setFill(0.95, 0.96, 0.98)
  page.rect(MARGIN, y - 16, CONTENT_W, 16, true, false)
  page.setFill(0.35, 0.4, 0.48)
  page.text('BATTER', colX.name, y - 11, 8, true)
  page.text('R', colX.r, y - 11, 8, true, 'right')
  page.text('B', colX.b, y - 11, 8, true, 'right')
  page.text('4s', colX.f4, y - 11, 8, true, 'right')
  page.text('6s', colX.s6, y - 11, 8, true, 'right')
  page.text('SR', colX.sr, y - 11, 8, true, 'right')
  page.text('STATUS', colX.status, y - 11, 8, true, 'right')
  y -= 18

  page.setStroke(0.88, 0.9, 0.93)
  page.setLineWidth(0.5)

  for (const row of team.batting) {
    page.setFill(0.08, 0.11, 0.18)
    page.text(truncate(row.name, 28), colX.name, y - 11, 9, false)
    page.text(String(row.runs), colX.r, y - 11, 9, true, 'right')
    page.text(String(row.balls), colX.b, y - 11, 9, false, 'right')
    page.text(String(row.fours), colX.f4, y - 11, 9, false, 'right')
    page.text(String(row.sixes), colX.s6, y - 11, 9, false, 'right')
    page.text(row.strikeRate, colX.sr, y - 11, 9, false, 'right')
    if (row.isOut) page.setFill(0.82, 0.18, 0.18)
    else page.setFill(0.4, 0.45, 0.52)
    page.text(truncate(row.status, 14), colX.status, y - 11, 8.5, false, 'right')
    page.line(MARGIN, y - 15, PAGE_W - MARGIN, y - 15)
    y -= 16
  }

  y -= 6

  // Bowling Table Header
  const bowlX = {
    name: MARGIN + 8,
    o: MARGIN + 265,
    r: MARGIN + 335,
    w: MARGIN + 400,
    econ: PAGE_W - MARGIN - 8,
  }
  page.setFill(0.95, 0.96, 0.98)
  page.rect(MARGIN, y - 16, CONTENT_W, 16, true, false)
  page.setFill(0.35, 0.4, 0.48)
  page.text('BOWLER', bowlX.name, y - 11, 8, true)
  page.text('O', bowlX.o, y - 11, 8, true, 'right')
  page.text('R', bowlX.r, y - 11, 8, true, 'right')
  page.text('W', bowlX.w, y - 11, 8, true, 'right')
  page.text('ECON', bowlX.econ, y - 11, 8, true, 'right')
  y -= 18

  if (team.bowling.length === 0) {
    page.setFill(0.45, 0.5, 0.56)
    page.text('No bowling recorded', bowlX.name, y - 11, 8.5, false)
    y -= 16
  } else {
    for (const row of team.bowling) {
      page.setFill(0.08, 0.11, 0.18)
      page.text(truncate(row.name, 28), bowlX.name, y - 11, 9, false)
      page.text(row.overs, bowlX.o, y - 11, 9, false, 'right')
      page.text(String(row.runs), bowlX.r, y - 11, 9, false, 'right')
      page.text(String(row.wickets), bowlX.w, y - 11, 9, true, 'right')
      page.text(row.economy, bowlX.econ, y - 11, 9, false, 'right')
      page.line(MARGIN, y - 15, PAGE_W - MARGIN, y - 15)
      y -= 16
    }
  }

  return y - 12
}

function drawScoreVsOversPdf(
  page: PdfPage,
  charts: MatchChartData,
  boxX: number,
  boxTopY: number,
  boxW: number,
  boxH: number,
) {
  // Card frame
  page.setFill(0.99, 0.99, 1.0)
  page.setStroke(0.82, 0.85, 0.9)
  page.setLineWidth(1)
  page.rect(boxX, boxTopY - boxH, boxW, boxH, true, true)

  page.setFill(0.06, 0.09, 0.16)
  page.text('Score vs Overs (Cumulative Progression)', boxX + 14, boxTopY - 20, 11.5, true)

  // Legend
  page.setFill(0.23, 0.51, 0.96)
  page.circle(boxX + 18, boxTopY - 34, 3.5, true, false)
  page.setFill(0.2, 0.25, 0.33)
  page.text(truncate(charts.teamA.name, 20), boxX + 26, boxTopY - 37, 8.5, true)

  page.setFill(0.97, 0.45, 0.09)
  page.circle(boxX + 170, boxTopY - 34, 3.5, true, false)
  page.setFill(0.2, 0.25, 0.33)
  page.text(truncate(charts.teamB.name, 20), boxX + 178, boxTopY - 37, 8.5, true)

  page.setFill(0.93, 0.26, 0.26)
  page.circle(boxX + 325, boxTopY - 34, 3.5, true, false)
  page.setFill(0.2, 0.25, 0.33)
  page.text('Wicket', boxX + 333, boxTopY - 37, 8.5, true)

  const padL = 48
  const padR = 20
  const padT = 50
  const padB = 34
  const plotX = boxX + padL
  const plotBottomY = boxTopY - boxH + padB
  const plotW = boxW - padL - padR
  const plotH = boxH - padT - padB

  const yMax = niceCeiling(charts.maxCumulativeRuns)
  const totalOvers = Math.max(1, charts.totalOvers)
  const xOf = (ov: number) => plotX + (ov / totalOvers) * plotW
  const yOf = (r: number) => plotBottomY + (r / yMax) * plotH

  // Gridlines
  page.setStroke(0.88, 0.9, 0.94)
  page.setLineWidth(0.6)
  page.setDash('3 3')
  for (let i = 0; i <= 4; i++) {
    const val = Math.round((yMax * i) / 4)
    const gy = yOf(val)
    page.line(plotX, gy, plotX + plotW, gy)
    page.setFill(0.45, 0.5, 0.58)
    page.text(String(val), plotX - 6, gy - 3, 8, false, 'right')
  }
  for (let ov = 0; ov <= totalOvers; ov++) {
    const gx = xOf(ov)
    page.line(gx, plotBottomY, gx, plotBottomY + plotH)
    page.setFill(0.45, 0.5, 0.58)
    page.text(ov === 0 ? '0' : `Ov ${ov}`, gx, plotBottomY - 12, 8, false, 'center')
  }
  page.clearDash()

  // Axes
  page.setStroke(0.55, 0.6, 0.68)
  page.setLineWidth(1)
  page.line(plotX, plotBottomY, plotX + plotW, plotBottomY)
  page.line(plotX, plotBottomY, plotX, plotBottomY + plotH)

  // Lines
  const drawSeries = (series: TeamChartDataSeries, rgb: [number, number, number]) => {
    if (series.linePoints.length > 1) {
      page.setStroke(rgb[0], rgb[1], rgb[2])
      page.setLineWidth(2.2)
      page.polyline(
        series.linePoints.map(p => ({ x: xOf(p.overPos), y: yOf(p.cumulativeRuns) })),
      )
    }
    series.linePoints.forEach((p, idx) => {
      const cx = xOf(p.overPos)
      const cy = yOf(p.cumulativeRuns)
      if (p.isWicket) {
        page.setFill(0.93, 0.26, 0.26)
        page.setStroke(1, 1, 1)
        page.setLineWidth(1)
        page.circle(cx, cy, 3.6, true, true)
      } else if (idx === series.linePoints.length - 1 && idx > 0) {
        page.setFill(rgb[0], rgb[1], rgb[2])
        page.circle(cx, cy, 3.2, true, false)
      }
    })
  }

  drawSeries(charts.teamA, [0.23, 0.51, 0.96])
  drawSeries(charts.teamB, [0.97, 0.45, 0.09])

  page.setFill(0.35, 0.4, 0.48)
  page.text('Overs', plotX + plotW / 2, boxTopY - boxH + 8, 8.5, true, 'center')
}

type TeamChartDataSeries = MatchChartData['teamA']

function drawManhattanPdf(
  page: PdfPage,
  charts: MatchChartData,
  boxX: number,
  boxTopY: number,
  boxW: number,
  boxH: number,
) {
  page.setFill(0.99, 0.99, 1.0)
  page.setStroke(0.82, 0.85, 0.9)
  page.setLineWidth(1)
  page.rect(boxX, boxTopY - boxH, boxW, boxH, true, true)

  page.setFill(0.06, 0.09, 0.16)
  page.text('Manhattan of Overs (Runs per Over)', boxX + 14, boxTopY - 20, 11.5, true)

  page.setFill(0.23, 0.51, 0.96)
  page.circle(boxX + 18, boxTopY - 34, 3.5, true, false)
  page.setFill(0.2, 0.25, 0.33)
  page.text(truncate(charts.teamA.name, 20), boxX + 26, boxTopY - 37, 8.5, true)

  page.setFill(0.97, 0.45, 0.09)
  page.circle(boxX + 170, boxTopY - 34, 3.5, true, false)
  page.setFill(0.2, 0.25, 0.33)
  page.text(truncate(charts.teamB.name, 20), boxX + 178, boxTopY - 37, 8.5, true)

  page.setFill(0.93, 0.26, 0.26)
  page.circle(boxX + 325, boxTopY - 34, 3.5, true, false)
  page.setFill(0.2, 0.25, 0.33)
  page.text('Wicket', boxX + 333, boxTopY - 37, 8.5, true)

  const padL = 48
  const padR = 20
  const padT = 52
  const padB = 34
  const plotX = boxX + padL
  const plotBottomY = boxTopY - boxH + padB
  const plotW = boxW - padL - padR
  const plotH = boxH - padT - padB

  const yMax = niceCeiling(charts.maxOverRuns)
  const totalOvers = Math.max(1, charts.totalOvers)
  const groupW = plotW / totalOvers
  const barW = Math.min(24, Math.max(7, groupW * 0.3))
  const gap = Math.min(6, Math.max(2, groupW * 0.08))
  const hOf = (r: number) => (r / yMax) * plotH

  page.setStroke(0.88, 0.9, 0.94)
  page.setLineWidth(0.6)
  page.setDash('3 3')
  for (let i = 0; i <= 4; i++) {
    const val = Math.round((yMax * i) / 4)
    const gy = plotBottomY + hOf(val)
    page.line(plotX, gy, plotX + plotW, gy)
    page.setFill(0.45, 0.5, 0.58)
    page.text(String(val), plotX - 6, gy - 3, 8, false, 'right')
  }
  page.clearDash()

  page.setStroke(0.55, 0.6, 0.68)
  page.setLineWidth(1)
  page.line(plotX, plotBottomY, plotX + plotW, plotBottomY)
  page.line(plotX, plotBottomY, plotX, plotBottomY + plotH)

  for (let i = 0; i < totalOvers; i++) {
    const bA = charts.teamA.overBars[i]
    const bB = charts.teamB.overBars[i]
    const centerX = plotX + groupW * (i + 0.5)
    const xA = centerX - gap / 2 - barW
    const xB = centerX + gap / 2

    const hA = bA?.runs ? Math.max(2, hOf(bA.runs)) : 2
    const hB = bB?.runs ? Math.max(2, hOf(bB.runs)) : 2

    page.setFill(bA?.balls ? 0.23 : 0.78, bA?.balls ? 0.51 : 0.84, bA?.balls ? 0.96 : 0.96)
    page.rect(xA, plotBottomY, barW, hA, true, false)
    if (bA && bA.balls > 0) {
      page.setFill(0.15, 0.2, 0.28)
      page.text(String(bA.runs), xA + barW / 2, plotBottomY + hA + 4, 8, true, 'center')
      if (bA.wickets > 0) {
        page.setFill(0.93, 0.26, 0.26)
        page.circle(xA + barW / 2, plotBottomY + hA + 15, 3.2, true, false)
      }
    }

    page.setFill(bB?.balls ? 0.97 : 0.98, bB?.balls ? 0.45 : 0.82, bB?.balls ? 0.09 : 0.72)
    page.rect(xB, plotBottomY, barW, hB, true, false)
    if (bB && bB.balls > 0) {
      page.setFill(0.15, 0.2, 0.28)
      page.text(String(bB.runs), xB + barW / 2, plotBottomY + hB + 4, 8, true, 'center')
      if (bB.wickets > 0) {
        page.setFill(0.93, 0.26, 0.26)
        page.circle(xB + barW / 2, plotBottomY + hB + 15, 3.2, true, false)
      }
    }

    page.setFill(0.45, 0.5, 0.58)
    page.text(`Ov ${i + 1}`, centerX, plotBottomY - 12, 8, false, 'center')
  }

  page.setFill(0.35, 0.4, 0.48)
  page.text('Overs', plotX + plotW / 2, boxTopY - boxH + 8, 8.5, true, 'center')
}

function assemblePdf(pages: PdfPage[]): Uint8Array {
  // Object map:
  // 1: Catalog
  // 2: Pages
  // 3: Font Helvetica (/F1)
  // 4: Font Helvetica-Bold (/F2)
  // 5.. : pairs of (Page obj, Content stream obj)
  const objects: string[] = []
  const pageIds: number[] = []

  pages.forEach((_, i) => {
    pageIds.push(5 + i * 2)
  })

  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

  pages.forEach((pg, i) => {
    const pageObjId = 5 + i * 2
    const contentObjId = pageObjId + 1
    const stream = pg.stream()
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    )
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  })

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  objects.forEach((body, idx) => {
    offsets.push(pdf.length)
    pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`
  })

  const xrefPos = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`

  const bytes = new Uint8Array(pdf.length)
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff
  }
  return bytes
}

export function buildMatchScorecardPdf(opts: {
  scorecard: MatchScorecard
  charts: MatchChartData
  joinCode?: string
  overs?: number
}): Uint8Array {
  const { scorecard, charts, joinCode, overs } = opts
  const pages: PdfPage[] = []

  // ---- Page 1: Summary, Player of the Match & Full Scorecards ----
  const p1 = new PdfPage()
  pages.push(p1)

  let y = PAGE_H - MARGIN

  // Top Header Banner
  p1.setFill(0.06, 0.09, 0.16)
  p1.rect(MARGIN, y - 54, CONTENT_W, 54, true, false)
  p1.setFill(1, 1, 1)
  p1.text('FoldCricket - Official Match Scorecard', MARGIN + 16, y - 24, 15, true)
  p1.setFill(0.75, 0.82, 0.92)
  const metaParts = [
    joinCode ? `Room ${joinCode}` : null,
    overs ? `${overs} ${overs === 1 ? 'Over' : 'Overs'}` : null,
    new Date().toISOString().slice(0, 10),
  ]
    .filter(Boolean)
    .join(' | ')
  p1.text(metaParts, MARGIN + 16, y - 41, 9, false)
  y -= 66

  // Result Banner
  p1.setFill(0.94, 0.98, 0.95)
  p1.setStroke(0.13, 0.77, 0.37)
  p1.setLineWidth(1)
  p1.rect(MARGIN, y - 34, CONTENT_W, 34, true, true)
  p1.setFill(0.08, 0.45, 0.22)
  p1.text(
    truncate(scorecard.winReason || 'Match Completed', 75),
    MARGIN + 12,
    y - 14,
    11,
    true,
  )
  p1.setFill(0.25, 0.32, 0.38)
  p1.text(
    `${truncate(scorecard.teamA.name, 24)} ${scorecard.teamA.runs}/${scorecard.teamA.wickets} vs ${truncate(scorecard.teamB.name, 24)} ${scorecard.teamB.runs}/${scorecard.teamB.wickets}`,
    MARGIN + 12,
    y - 27,
    9,
    false,
  )
  y -= 46

  // Player of the Match Box
  if (scorecard.playerOfMatch) {
    const mom = scorecard.playerOfMatch
    p1.setFill(1.0, 0.98, 0.91)
    p1.setStroke(0.92, 0.7, 0.03)
    p1.rect(MARGIN, y - 38, CONTENT_W, 38, true, true)
    p1.setFill(0.68, 0.45, 0.02)
    p1.text('PLAYER OF THE MATCH', MARGIN + 12, y - 14, 8.5, true)
    p1.setFill(0.06, 0.09, 0.16)
    p1.text(
      `${truncate(mom.name, 28)} (${truncate(mom.teamName, 24)})`,
      MARGIN + 12,
      y - 28,
      10.5,
      true,
    )
    p1.setFill(0.35, 0.4, 0.48)
    p1.text(truncate(mom.reason, 46), PAGE_W - MARGIN - 12, y - 28, 9, false, 'right')
    y -= 50
  }

  // Team A & Team B Scorecards (start a fresh page if Team B won't fit)
  y = drawTeamSection(p1, scorecard.teamA, y, scorecard.winner === 'A')

  const estimatedBHeight =
    90 + (scorecard.teamB.batting.length + Math.max(1, scorecard.teamB.bowling.length)) * 16
  if (y - estimatedBHeight < MARGIN + 20) {
    const pExtra = new PdfPage()
    pages.push(pExtra)
    drawTeamSection(pExtra, scorecard.teamB, PAGE_H - MARGIN, scorecard.winner === 'B')
  } else {
    drawTeamSection(p1, scorecard.teamB, y, scorecard.winner === 'B')
  }

  // ---- Charts Page: Score vs Overs + Manhattan of Overs ----
  const pCharts = new PdfPage()
  pages.push(pCharts)

  let cy = PAGE_H - MARGIN
  pCharts.setFill(0.06, 0.09, 0.16)
  pCharts.rect(MARGIN, cy - 42, CONTENT_W, 42, true, false)
  pCharts.setFill(1, 1, 1)
  pCharts.text('Match Progression & Over Analysis Charts', MARGIN + 16, cy - 26, 13.5, true)
  cy -= 58

  const chartBoxH = 295
  drawScoreVsOversPdf(pCharts, charts, MARGIN, cy, CONTENT_W, chartBoxH)
  cy -= chartBoxH + 22
  drawManhattanPdf(pCharts, charts, MARGIN, cy, CONTENT_W, chartBoxH)

  pCharts.setFill(0.45, 0.5, 0.58)
  pCharts.text('Generated by FoldCricket', PAGE_W / 2, MARGIN - 12, 8, false, 'center')

  return assemblePdf(pages)
}

export function downloadMatchScorecardPdf(opts: {
  scorecard: MatchScorecard
  charts: MatchChartData
  joinCode?: string
  overs?: number
}): void {
  const bytes = buildMatchScorecardPdf(opts)
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const blob = new Blob([buffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const code = (opts.joinCode || 'Match').replace(/[^A-Za-z0-9_-]/g, '')
  link.href = url
  link.download = `FoldCricket-${code}-Scorecard.pdf`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
