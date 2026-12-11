'use strict';
'require baseclass';

const globals = new Set((
    'blob lua-init lua-gc writable writeable debug chdir ctrack-timeouts ctrack-disable ' +
    'payload-disable server ipcache-lifetime ipcache-hostname reasm-disable qnum user uid ' +
    'fwmark bind-fix4 bind-fix6 daemon pidfile intercept interpreter dry-run help version'
).split(' '));
const managed = new Set('new qnum user uid fwmark daemon pidfile intercept interpreter dry-run version help'.split(' '));

function option(text) {
    const m = text.match(/^([ \t]*)--([a-zA-Z0-9][\w-]*)(?:([ \t]*=|[ \t]+)(.*))?$/);
    if (!m) return null;
    const [, indent, name, separator, value] = m;
    return {
        indent, name,
        // A trailing space on a bare flag is formatting, not a value.
        separator: value === '' && separator && !separator.includes('=') ? undefined : separator,
        value: value === '' && separator && !separator.includes('=') ? undefined : value
    };
}

function encode(item) {
    return item.indent + '--' + item.name +
        (item.value === undefined ? '' : (item.separator || '=') + item.value);
}

function chunks(line) {
    if (/^\s*#/.test(line)) return [line];
    let quote = '', escaped = false, begin = 0;
    const pieces = [];
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (escaped) { escaped = false; continue; }
        if (c === '\\' && quote !== "'") { escaped = true; continue; }
        if (quote) {
            if (c === quote) quote = '';
            continue;
        }
        if (c === '"' || c === "'") { quote = c; continue; }
        if (i > begin && /\s/.test(line[i - 1]) && /^--[a-zA-Z0-9][\w-]*(?=[=\s]|$)/.test(line.slice(i))) {
            if (!line.slice(begin, i).trim()) continue;
            // Keep the original argument text, including escapes.
            pieces.push(line.slice(begin, i).trimEnd());
            begin = i;
        }
    }
    if (quote || escaped) return null;
    pieces.push(line.slice(begin));
    return pieces;
}

function parse(text) {
    const doc = { source: text, global: [], rules: [], tail: null, blocked: false, lastNewline: text.endsWith('\n') };
    if (!text) return doc;
    const lines = text.split(/\r?\n/);
    if (doc.lastNewline) lines.pop();
    let current = null;
    for (const line of lines) {
        const parts = chunks(line);
        if (!parts) {
            doc.blocked = true;
            return doc;
        }
        for (const raw of parts) {
            const item = option(raw);
            if (item?.name === 'new') {
                if (!current) doc.rules.push({ marker: null, lines: [] });
                current = { marker: raw, lines: [] };
                doc.rules.push(current);
            } else if (item && globals.has(item.name)) {
                doc.global.push(raw);
            } else if (!current && (!raw.trim() || /^\s*#/.test(raw))) {
                doc.global.push(raw);
            } else {
                if (!current) {
                    current = { marker: null, lines: [] };
                    doc.rules.push(current);
                }
                current.lines.push(raw);
            }
        }
    }
    const last = doc.rules[doc.rules.length - 1];
    if (last?.marker && option(last.marker)?.value === undefined &&
        last.lines.every(line => !line.trim() || /^\s*#/.test(line))) doc.tail = doc.rules.pop();
    return doc;
}

function serialize(doc) {
    if (doc.blocked) return doc.source;
    const lines = [...doc.global];
    doc.rules.forEach((rule, index) => {
        if (index) {
            lines.push(rule.marker || '--new');
        } else if (rule.marker) {
            const mark = option(rule.marker);
            // nfqws2 already has a first profile. Do not insert a leading --new.
            if (mark?.value !== undefined) lines.push(encode({ ...mark, name: 'name' }));
        }
        lines.push(...rule.lines);
    });
    if (doc.tail && doc.rules.length) lines.push(doc.tail.marker, ...doc.tail.lines);
    else if (doc.tail) lines.push(...doc.tail.lines);
    return lines.join('\n') + (lines.length && doc.lastNewline ? '\n' : '');
}

function luaParts(value) {
    const pieces = [];
    let start = 0, escaped = false;
    for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        if (escaped) { escaped = false; continue; }
        if (ch === '\\') { escaped = true; continue; }
        if (ch === ':') {
            pieces.push(value.slice(start, i));
            start = i + 1;
        }
    }
    pieces.push(value.slice(start));
    return {
        fn: pieces.shift() || '',
        args: pieces.map(part => {
            const at = part.indexOf('=');
            return at < 0 ? { key: part, value: undefined } :
                { key: part.slice(0, at), value: part.slice(at + 1) };
        })
    };
}

function encodeLua(action) {
    return [action.fn, ...action.args.map(arg => arg.value === undefined ? arg.key : arg.key + '=' + arg.value)].join(':');
}

function helpOptions(help) {
    const result = {};
    for (const line of help.split('\n')) {
        const m = line.match(/^[ \t]*--([A-Za-z0-9][\w-]*)([^;]*?)[ \t]*(?:;[ \t]*(.*))?$/);
        if (!m || m[1].length > 64) continue;
        result[m[1]] = { syntax: m[2].trim(), description: (m[3] || '').trim() };
    }
    return result;
}

function kind(name) {
    if (name === 'lua-desync') return 'action';
    if (['payload', 'in-range', 'out-range'].includes(name)) return 'scope';
    if (/^(filter-|hostlist|ipset)/.test(name)) return 'filter';
    if (['template', 'import', 'name', 'skip', 'cookie'].includes(name)) return 'profile';
    return globals.has(name) ? 'global' : 'custom';
}

return baseclass.extend({ globals, managed, option, encode, parse, serialize, luaParts, encodeLua, helpOptions, kind });
