'use strict';

/**
 * 统计看板用的纯 SVG 图表（无第三方库）。
 * 每个函数都返回 SVG 字符串，直接塞进容器即可。
 */

(function () {
  const COLOR = {
    accent: '#d8a35c',
    accentSoft: 'rgba(216, 163, 92, 0.18)',
    bar: '#4a4b53',
    barHi: '#d8a35c',
    line: '#2b2c31',
    text: '#8a8b93',
    dim: '#5f6068',
    levels: { 轻微: '#c8a26a', 一般: '#cf6b63', 严重: '#8f3b35' }
  };

  function esc(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /** 柱状图：data = [{ label, count }] */
  function barChart(data, options = {}) {
    const width = 640;
    const height = options.height || 200;
    const padding = { top: 24, right: 8, bottom: 30, left: 8 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;
    const max = Math.max(1, ...data.map(d => d.count));
    const gap = data.length > 8 ? 8 : 14;
    const barW = Math.max(8, (chartW - gap * (data.length - 1)) / data.length);
    const baseY = padding.top + chartH;

    const tickValues = Array.from(new Set([0, Math.round(max / 2), max]));
    const grid = tickValues
      .map(value => {
        const ratio = value / max;
        const y = baseY - chartH * ratio;
        return `<line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="${
          COLOR.line
        }" stroke-dasharray="${ratio === 0 ? '0' : '3 4'}"/>
        <text x="${padding.left}" y="${y - 4}" font-size="10" fill="${COLOR.dim}">${value}</text>`;
      })
      .join('');

    const bars = data
      .map((d, i) => {
        const h = d.count ? Math.max(3, (d.count / max) * chartH) : 2;
        const x = padding.left + i * (barW + gap);
        const y = baseY - h;
        const fill = d.count ? (d.highlight ? COLOR.barHi : COLOR.bar) : '#26272c';
        return `<g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(
          1
        )}" rx="3" fill="${fill}"><title>${esc(d.label)}：${d.count} 条</title></rect>
          <text x="${(x + barW / 2).toFixed(1)}" y="${baseY + 16}" font-size="10" fill="${
          d.highlight ? COLOR.accent : COLOR.text
        }" text-anchor="middle">${esc(d.label)}</text>
          ${
            d.count
              ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(
                  1
                )}" font-size="10" fill="#b9bac0" text-anchor="middle">${d.count}</text>`
              : ''
          }
        </g>`;
      })
      .join('');

    return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none">${grid}${bars}</svg>`;
  }

  function polar(cx, cy, r, angle) {
    const rad = ((angle - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function arcPath(cx, cy, rOuter, rInner, start, end) {
    const s1 = polar(cx, cy, rOuter, start);
    const e1 = polar(cx, cy, rOuter, end);
    const s2 = polar(cx, cy, rInner, end);
    const e2 = polar(cx, cy, rInner, start);
    const large = end - start > 180 ? 1 : 0;
    return [
      `M ${s1.x.toFixed(2)} ${s1.y.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 ${large} 1 ${e1.x.toFixed(2)} ${e1.y.toFixed(2)}`,
      `L ${s2.x.toFixed(2)} ${s2.y.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 ${large} 0 ${e2.x.toFixed(2)} ${e2.y.toFixed(2)}`,
      'Z'
    ].join(' ');
  }

  /** 等级分布环形图 */
  function donutChart(levels) {
    const order = ['严重', '一般', '轻微'];
    const items = order.map(k => ({ key: k, value: levels[k] || 0 })).filter(i => i.value > 0);
    const total = items.reduce((sum, i) => sum + i.value, 0);
    const size = 190;
    const cx = size / 2;
    const cy = size / 2;

    if (!total) {
      return `<div class="chart-empty">还没有违纪记录</div>`;
    }

    let angle = 0;
    const paths = items
      .map(item => {
        const sweep = (item.value / total) * 360;
        const start = angle;
        const end = angle + Math.max(sweep, 0.6);
        angle = end;
        return `<path d="${arcPath(cx, cy, 78, 52, start, end)}" fill="${
          COLOR.levels[item.key]
        }"><title>${item.key}：${item.value} 条</title></path>`;
      })
      .join('');

    const legend = items
      .map(
        item =>
          `<li><i style="background:${COLOR.levels[item.key]}"></i>${item.key}<b>${item.value}</b></li>`
      )
      .join('');

    return `<div class="donut-wrap">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
        ${paths}
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="24" font-weight="700" fill="#e7e7ea">${total}</text>
        <text x="${cx}" y="${cy + 18}" text-anchor="middle" font-size="11" fill="${COLOR.text}">条违纪</text>
      </svg>
      <ul class="donut-legend">${legend}</ul>
    </div>`;
  }

  /** 成员违纪排行（横条） */
  function memberBars(rows, limit = 8) {
    const data = rows.slice(0, limit);
    if (!data.length) return `<div class="chart-empty">还没有违纪记录</div>`;
    const max = Math.max(1, ...data.map(r => r.count));
    const items = data
      .map(r => {
        const pct = Math.max(4, Math.round((r.count / max) * 100));
        return `<li>
          <span class="mb-name">${esc(r.name)}</span>
          <span class="mb-track"><i style="width:${pct}%"></i></span>
          <b class="mb-count">${r.count}</b>
        </li>`;
      })
      .join('');
    return `<ul class="member-bars">${items}</ul>`;
  }

  /** 活跃热力图：最近 weeks 周 */
  function heatmap(entries, weeks = 18) {
    const counts = new Map();
    for (const e of entries) {
      if (e.deletedAt) continue;
      counts.set(e.date, (counts.get(e.date) || 0) + 1);
    }

    const cell = 15;
    const gap = 3;
    const left = 24;
    const top = 4;
    const width = left + weeks * (cell + gap);
    const height = top + 7 * (cell + gap) + 16;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // 对齐到本周一
    const offsetToMonday = (today.getDay() + 6) % 7;
    const end = new Date(today);
    end.setDate(end.getDate() - offsetToMonday + 6); // 本周日
    const start = new Date(end);
    start.setDate(start.getDate() - (weeks * 7 - 1));

    const max = Math.max(1, ...counts.values());
    const cells = [];
    const dayLabels = ['一', '', '三', '', '五', '', '日'];

    for (let w = 0; w < weeks; w++) {
      for (let d = 0; d < 7; d++) {
        const date = new Date(start);
        date.setDate(start.getDate() + w * 7 + d);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
          date.getDate()
        ).padStart(2, '0')}`;
        const count = counts.get(key) || 0;
        const intensity = count ? 0.25 + (count / max) * 0.75 : 0;
        const fill = count ? `rgba(216, 163, 92, ${intensity.toFixed(2)})` : '#232428';
        const x = left + w * (cell + gap);
        const y = top + d * (cell + gap);
        cells.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${fill}"><title>${key}：${count} 条</title></rect>`
        );
      }
    }

    const labels = dayLabels
      .map((text, d) =>
        text
          ? `<text x="${left - 6}" y="${top + d * (cell + gap) + cell - 3}" font-size="9" fill="${COLOR.dim}" text-anchor="end">${text}</text>`
          : ''
      )
      .join('');

    const monthTicks = [];
    let lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      const date = new Date(start);
      date.setDate(start.getDate() + w * 7);
      if (date.getMonth() !== lastMonth) {
        lastMonth = date.getMonth();
        monthTicks.push(
          `<text x="${left + w * (cell + gap)}" y="${height - 3}" font-size="9" fill="${COLOR.dim}">${
            date.getMonth() + 1
          }月</text>`
        );
      }
    }

    return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}">
      ${labels}${cells.join('')}${monthTicks.join('')}
    </svg>`;
  }

  window.Charts = { barChart, donutChart, memberBars, heatmap, COLOR };
})();
