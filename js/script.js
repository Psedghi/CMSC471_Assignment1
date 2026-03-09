// chart dimensions
const margin1 = { top: 80, right: 60, bottom: 60, left: 100 };
const width1 = 800 - margin1.left - margin1.right;
const height1 = 600 - margin1.top - margin1.bottom;
const CTX_H   = 28;  // height of brush strip
const CTX_BOT = 32;  // room for brush axis + label
const SVG1_H  = margin1.top + height1 + margin1.bottom;

const margin2 = { top: 80, right: 60, bottom: 60, left: 100 };
const width2 = 800 - margin2.left - margin2.right;
const height2 = 600 - margin2.top - margin2.bottom;
const SVG2_H  = margin2.top + height2 + margin2.bottom;

// income measure display names
const MEASURES = {
    'fs_fam': 'Family Income (Full Sample)',
    'fd_fam': 'Family Income (First Dollar)',
    'fs_ind': 'Individual Income (Full Sample)',
    'fd_ind': 'Individual Income (First Dollar)'
};

// global state
let stateData  = [];  // table 2: [{state_fips, state_name, cohort, cohort_mean}]
let table3Data = [];  // table 3: [{cohort, cohort_means_*, fs_fam_p1...p100, ...}]
let selState   = 'MD';
let selMeasure = 'fs_fam';
let brushRange = null;  // [startYear, endYear] from brush, or null

let svg1, g1, svg2, g2;
let xSc1, ySc1, xSc2, ySc2, colorSc;

const tip = d3.select('body').append('div').attr('class', 'tooltip').style('opacity', 0);

function init() {
    svg1 = d3.select('#chart1').append('svg')
        .attr('width',  width1 + margin1.left + margin1.right)
        .attr('height', SVG1_H);
    g1 = svg1.append('g').attr('transform', `translate(${margin1.left},${margin1.top})`);

    svg2 = d3.select('#chart2').append('svg')
        .attr('width',  width2 + margin2.left + margin2.right)
        .attr('height', SVG2_H);
    g2 = svg2.append('g').attr('transform', `translate(${margin2.left},${margin2.top})`);

    Promise.all([
        d3.csv('data/table2_state_absmob_by_cohort.csv'),
        d3.csv('data/table3_absmob_by_cohort_parpctile_gnd.csv')
    ]).then(([rawidth2, raw3]) => {
        parseTable2(rawidth2);
        parseTable3(raw3);
        setupControls();
        buildChart1();
        buildChart2();
    }).catch(err => console.error('Error loading data:', err));
}

function parseTable2(rows) {
    stateData = rows.map(r => ({
        state_fips:  +(r.state_fips  || r['\ufeffstate_fips']),
        state_name:  (r.state_name   || r['\ufeffstate_name'] || '').trim(),
        cohort:      +r.cohort,
        cohort_mean: +r.cohort_mean
    })).filter(d => d.state_name && !isNaN(d.cohort_mean));
}

function parseTable3(rows) {
    // wide-format CSV: 100 percentile columns per measure, plus cohort means
    table3Data = rows.map(r => {
        const cohort = +(r.cohort || r['\ufeffcohort']);
        const obj = { cohort };
        ['fs_fam', 'fd_fam', 'fs_ind', 'fd_ind'].forEach(m => {
            obj[`cohort_means_${m}`] = +r[`cohort_means_${m}`];
            for (let p = 1; p <= 100; p++) {
                obj[`${m}_p${p}`] = +r[`abs_mob_pos_par_${m}_p${p}`];
            }
        });
        return obj;
    }).filter(d => !isNaN(d.cohort)).sort((a, b) => a.cohort - b.cohort);
}

function setupControls() {
    // state dropdown
    const states = [...new Set(stateData.map(d => d.state_name))].sort();
    const stSel = d3.select('#stateSelect');
    stSel.append('option').attr('value', '').text('— None —');
    states.forEach(s => stSel.append('option').attr('value', s).text(s));
    stSel.property('value', selState);
    stSel.on('change', function() {
        selState = this.value;
        refreshHighlightState();
    });

    // measure dropdown
    const mSel = d3.select('#measureSelect');
    Object.entries(MEASURES).forEach(([k, v]) =>
        mSel.append('option').attr('value', k).text(v)
    );
    mSel.property('value', selMeasure);
    mSel.on('change', function() {
        selMeasure = this.value;
        refreshChart2Lines();
    });
}


//  Chart 1: state mobility trends 

const COHORT_YEARS = [1940, 1950, 1960, 1970, 1980];

function buildChart1() {
    xSc1 = d3.scaleLinear().domain([1940, 1980]).range([0, width1]);
    ySc1 = d3.scaleLinear().domain([0, 1]).range([height1, 0]);

    // clip path keeps lines inside the chart area
    g1.append('defs').append('clipPath').attr('id', 'clip1')
        .append('rect').attr('width', width1).attr('height', height1);

    g1.append('g').attr('class', 'x-axis')
        .attr('transform', `translate(0,${height1})`)
        .call(d3.axisBottom(xSc1).tickValues(COHORT_YEARS).tickFormat(d3.format('d')));

    g1.append('g').attr('class', 'y-axis')
        .call(d3.axisLeft(ySc1).tickFormat(d3.format('.0%')).ticks(6));

    g1.append('text').attr('class', 'axis-label')
        .attr('x', width1 / 2).attr('y', height1 + 35)
        .attr('text-anchor', 'middle').text('Birth Cohort');

    g1.append('text').attr('class', 'axis-label')
        .attr('transform', 'rotate(-90)')
        .attr('x', -height1 / 2).attr('y', -60)
        .attr('text-anchor', 'middle').text('% Children Earning More Than Parents');

    const linesG = g1.append('g').attr('clip-path', 'url(#clip1)');

    // draw all state lines in gray
    const byState = d3.group(stateData, d => d.state_name);
    const lineGen1 = d3.line()
        .x(d => xSc1(d.cohort))
        .y(d => ySc1(d.cohort_mean))
        .defined(d => !isNaN(d.cohort_mean));

    byState.forEach((vals, name) => {
        const sorted = [...vals].sort((a, b) => a.cohort - b.cohort);
        linesG.append('path')
            .datum(sorted)
            .attr('class', `state-line sl-${name}`)
            .attr('d', lineGen1)
            .on('mouseover', (ev, d) => showTip1(ev, d[0].state_name))
            .on('mousemove', moveTip)
            .on('mouseout',  hideTip);
    });

    // national average (from table 3 cohort means)
    const natData = COHORT_YEARS
        .map(y => { const r = table3Data.find(d => d.cohort === y); return r ? { cohort: y, mean: r.cohort_means_fs_fam } : null; })
        .filter(Boolean);

    linesG.append('path').datum(natData).attr('class', 'nat-line')
        .attr('d', d3.line().x(d => xSc1(d.cohort)).y(d => ySc1(d.mean)));

    // 50% reference line
    linesG.append('line').attr('class', 'ref-line')
        .attr('x1', 0).attr('x2', width1)
        .attr('y1', ySc1(0.5)).attr('y2', ySc1(0.5));

    // highlighted state drawn on top of everything else
    linesG.append('path').attr('class', 'hl-line');
    linesG.append('g').attr('class', 'hl-dots');

    // labels live outside clip path so they're never cropped
    const lastNat = natData.at(-1);
    g1.append('text').attr('class', 'nat-label')
        .attr('x', xSc1(lastNat.cohort) + 4).attr('y', ySc1(lastNat.mean) - 4)
        .text('US Avg');

    g1.append('text').attr('class', 'ref-label')
        .attr('x', 4).attr('y', ySc1(0.5) - 5)
        .text('50%');

    svg1.append('text').attr('class', 'chart-title')
        .attr('x', margin1.left + width1 / 2).attr('y', 28)
        .attr('text-anchor', 'middle')
        .text('Absolute Mobility by State & Birth Cohort');

    buildBrush();
    refreshHighlightState();
}

function showTip1(ev, stateName) {
    const rows = stateData.filter(d => d.state_name === stateName)
        .sort((a, b) => a.cohort - b.cohort);
    const lines = rows.map(r => `${r.cohort}: <b>${d3.format('.1%')(r.cohort_mean)}</b>`).join('<br>');
    tip.html(`<strong>${stateName}</strong><br>${lines}`)
        .style('opacity', 1)
        .style('left', (ev.pageX + 14) + 'px')
        .style('top',  (ev.pageY - 30) + 'px');
}

function buildBrush() {
    const left   = document.getElementById('handle-left');
    const right  = document.getElementById('handle-right');
    const fill   = document.getElementById('timeline-fill');
    const rStart = document.getElementById('range-start');
    const rEnd   = document.getElementById('range-end');
    const min = 1940, max = 1980;

    function update() {
        const l = +left.value, r = +right.value;
        const lo = Math.min(l, r), hi = Math.max(l, r);

        // position the fill bar between the two thumbs
        const pctLo = (lo - min) / (max - min) * 100;
        const pctHi = (hi - min) / (max - min) * 100;
        fill.style.left  = pctLo + '%';
        fill.style.width = (pctHi - pctLo) + '%';

        rStart.textContent = lo;
        rEnd.textContent   = hi;
        brushRange = [lo, hi];
        applyBrushToChart2();
    }

    left.addEventListener('input', update);
    right.addEventListener('input', update);
    update();
}

function refreshHighlightState() {
    g1.selectAll('.state-line').classed('dimmed', false).classed('selected', false);
    g1.select('.hl-line').attr('d', null);
    g1.select('.hl-dots').selectAll('*').remove();

    if (!selState) return;

    // dim all other lines
    g1.selectAll('.state-line').classed('dimmed', d => d[0].state_name !== selState);
    g1.selectAll(`.sl-${CSS.escape(selState)}`).classed('selected', true).classed('dimmed', false);

    const stRows = stateData
        .filter(d => d.state_name === selState && !isNaN(d.cohort_mean))
        .sort((a, b) => a.cohort - b.cohort);

    if (!stRows.length) return;

    g1.select('.hl-line')
        .datum(stRows)
        .attr('d', d3.line()
            .x(d => xSc1(d.cohort))
            .y(d => ySc1(d.cohort_mean))
            .defined(d => !isNaN(d.cohort_mean)));

    // dots on each data point for the selected state
    g1.select('.hl-dots').selectAll('circle')
        .data(stRows).join('circle')
        .attr('cx', d => xSc1(d.cohort))
        .attr('cy', d => ySc1(d.cohort_mean))
        .attr('r', 5)
        .on('mouseover', (ev, d) => {
            tip.html(`<strong>${d.state_name}</strong><br>Cohort: ${d.cohort}<br>Mobility: <b>${d3.format('.1%')(d.cohort_mean)}</b>`)
                .style('opacity', 1)
                .style('left', (ev.pageX + 14) + 'px')
                .style('top',  (ev.pageY - 30) + 'px');
        })
        .on('mousemove', moveTip)
        .on('mouseout',  hideTip);
}


//  Chart 2: mobility by parent income percentile 

function buildChart2() {
    // blue = 1940 (early cohorts), red = 1984 (recent cohorts)
    colorSc = d3.scaleSequential(d3.interpolateRdYlBu).domain([1984, 1940]);

    xSc2 = d3.scaleLinear().domain([1, 100]).range([0, width2]);
    ySc2 = d3.scaleLinear().domain([0, 1]).range([height2, 0]);

    g2.append('defs').append('clipPath').attr('id', 'clip2')
        .append('rect').attr('width', width2).attr('height', height2);

    g2.append('g').attr('class', 'x-axis')
        .attr('transform', `translate(0,${height2})`)
        .call(d3.axisBottom(xSc2).ticks(10));

    g2.append('g').attr('class', 'y-axis')
        .call(d3.axisLeft(ySc2).tickFormat(d3.format('.0%')).ticks(6));

    g2.append('text').attr('class', 'axis-label')
        .attr('x', width2 / 2).attr('y', height2 + 45)
        .attr('text-anchor', 'middle').text('Parent Income Percentile');

    g2.append('text').attr('class', 'axis-label')
        .attr('transform', 'rotate(-90)')
        .attr('x', -height2 / 2).attr('y', -62)
        .attr('text-anchor', 'middle').text('% Children Earning More Than Parents');

    g2.append('line').attr('class', 'ref-line')
        .attr('x1', 0).attr('x2', width2)
        .attr('y1', ySc2(0.5)).attr('y2', ySc2(0.5));

    g2.append('text').attr('class', 'ref-label')
        .attr('x', 4).attr('y', ySc2(0.5) - 5)
        .text('50%');

    g2.append('g').attr('class', 'lines-g2').attr('clip-path', 'url(#clip2)');

    svg2.append('text').attr('class', 'chart-title')
        .attr('x', margin2.left + width2 / 2).attr('y', 28)
        .attr('text-anchor', 'middle')
        .text('Mobility Curve by Parent Income Level');

    refreshChart2Lines();
    buildLegend();
}

function refreshChart2Lines() {
    const data = table3Data.map(row => ({
        cohort: row.cohort,
        mean:   row[`cohort_means_${selMeasure}`],
        values: d3.range(1, 101).map(p => ({
            percentile: p,
            mobility:   row[`${selMeasure}_p${p}`]
        }))
    }));

    const lineGen = d3.line()
        .x(d => xSc2(d.percentile))
        .y(d => ySc2(d.mobility))
        .defined(d => !isNaN(d.mobility));

    g2.select('.lines-g2').selectAll('.cohort-line')
        .data(data, d => d.cohort)
        .join(
            enter => enter.append('path')
                .attr('class', 'cohort-line')
                .attr('d', d => lineGen(d.values))
                .style('stroke', d => colorSc(d.cohort))
                .on('mouseover', function(ev, d) {
                    d3.select(this).classed('hovered', true);
                    tip.html(`<strong>Cohort: ${d.cohort}</strong><br>Avg mobility: <b>${d3.format('.1%')(d.mean)}</b>`)
                        .style('opacity', 1)
                        .style('left', (ev.pageX + 14) + 'px')
                        .style('top',  (ev.pageY - 30) + 'px');
                })
                .on('mousemove', moveTip)
                .on('mouseout', function() {
                    d3.select(this).classed('hovered', false);
                    hideTip();
                }),
            update => update
                .transition().duration(350)
                .attr('d', d => lineGen(d.values))
                .style('stroke', d => colorSc(d.cohort)),
            exit => exit.remove()
        );

    applyBrushToChart2();
}

// dim cohort lines that are outside the brushed year range
function applyBrushToChart2() {
    if (!brushRange) {
        g2.selectAll('.cohort-line').classed('brushed', false).classed('faded', false);
        return;
    }
    const [c0, c1] = brushRange;
    g2.selectAll('.cohort-line')
        .classed('brushed', d => d.cohort >= c0 - 5 && d.cohort <= c1 + 5)
        .classed('faded',   d => !(d.cohort >= c0 - 5 && d.cohort <= c1 + 5));
}

function buildLegend() {
    const legW = 260, legH = 12;
    const legSvg = d3.select('#legend-gradient')
        .append('svg').attr('width', legW).attr('height', legH + 2);

    const grad = legSvg.append('defs').append('linearGradient')
        .attr('id', 'leg-grad').attr('x1', '0%').attr('x2', '100%');

    d3.range(0, 1.01, 0.1).forEach(t => {
        grad.append('stop')
            .attr('offset', `${t * 100}%`)
            .attr('stop-color', colorSc(1940 + t * (1984 - 1940)));
    });

    legSvg.append('rect')
        .attr('width', legW).attr('height', legH).attr('rx', 3)
        .style('fill', 'url(#leg-grad)');
}


//  tooltip helpers 

function moveTip(ev) {
    tip.style('left', (ev.pageX + 14) + 'px')
       .style('top',  (ev.pageY - 30) + 'px');
}
function hideTip() { tip.style('opacity', 0); }


window.addEventListener('load', init);
