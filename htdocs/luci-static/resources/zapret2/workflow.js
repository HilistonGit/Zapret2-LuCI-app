'use strict';
'require baseclass';
'require zapret2.strategy-model as model';

const kinds = {
    filter: _('Условие'), scope: _('Область действия'), action: _('Действие Lua'),
    profile: _('Настройка профиля'), global: _('При запуске'), custom: _('Параметр')
};
const quick = {
    'filter-tcp': _('TCP-порты'), 'filter-udp': _('UDP-порты'),
    'hostlist-domains': _('Домены'), 'filter-l7': _('Протокол приложения'),
    'payload': _('Тип данных пакета'), 'in-range': _('Входящий диапазон'),
    'out-range': _('Исходящий диапазон'), 'lua-desync': _('Вызов Lua'),
    'import': _('Импорт шаблона'), 'lua-init': _('Подключить Lua'),
    'blob': _('Подключить бинарные данные'), 'ipcache-hostname': _('Кэш имён хостов')
};
const ruleOptions = ['filter-tcp', 'filter-udp', 'hostlist-domains', 'filter-l7', 'payload',
    'in-range', 'out-range', 'lua-desync', 'import'];
const startOptions = ['lua-init', 'blob', 'ipcache-hostname'];

function control(label, click, className = '', attributes = {}) {
    return E('button', { type: 'button', class: 'z2-button ' + className, click, ...attributes }, [label]);
}
function stepInfo(line) {
    const item = model.option(line);
    if (!item) return { type: 'custom', title: _('Строка текста'), value: line };
    const type = model.kind(item.name);
    if (item.name === 'lua-desync') {
        const action = model.luaParts(item.value || '');
        return { type, title: action.fn || _('Выбрать функцию Lua'),
            value: action.args.map(arg => arg.value === undefined ? arg.key : arg.key + '=' + arg.value).join(' · ') };
    }
    return { type, title: quick[item.name] || '--' + item.name, value: item.value };
}

function cable(order, active) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 38 40');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const start = order % 2 === 0 ? 7 : 31;
    const end = 38 - start;
    const line = document.createElementNS(svg.namespaceURI, 'path');
    line.setAttribute('d', 'M' + start + ',0 C' + start + ',22 ' + end + ',16 ' + end + ',33');
    const arrow = document.createElementNS(svg.namespaceURI, 'path');
    arrow.setAttribute('d', 'M' + (end - 3) + ',32 L' + end + ',39 L' + (end + 3) + ',32 Z');
    arrow.setAttribute('class', 'z2-graph-arrow');
    svg.append(line, arrow);
    if (active) svg.classList.add('z2-graph-wire-active');
    return svg;
}

return baseclass.extend({
    create(builder) {
        this.builder = builder;
        this.dropZones = new WeakMap();
        this.root = E('div', { class: 'z2-flow' });
        this.reset();
        return this.root;
    },

    reset() {
        this.rule = undefined;
        this.node = null;
        this.clearDrag();
    },

    selectedItems() {
        return this.rule === -1 ? this.builder.doc.global : this.builder.doc.rules[this.rule]?.lines;
    },

    render() {
        const doc = this.builder.doc;
        if (doc.blocked) {
            this.root.replaceChildren(E('p', {}, [_('Для этой записи откройте текстовый редактор.')]),
                control(_('Открыть текст'), () => this.builder.setMode('text')));
            return;
        }
        if (this.rule === undefined || this.rule >= doc.rules.length) {
            const first = doc.rules.findIndex(rule => !this.isTemplate(rule));
            this.rule = first >= 0 ? first : doc.rules.length ? 0 : -1;
            this.node = null;
        }
        const items = this.selectedItems();
        if (this.node !== null && this.node >= items.length) this.node = null;
        const old = [...this.root.querySelectorAll('.z2-graph-chain')].map(chain => chain.scrollTop);
        this.root.replaceChildren(
            E('div', { class: 'z2-flow-lead' }, [
                E('div', {}, [
                    E('h3', {}, [_('Маршрут обработки')]),
                    E('p', {}, [_('Перетаскивайте узлы за ⠿. Стрелки показывают порядок сверху вниз.')])
                ]),
                control(_('Добавить правило'), () => this.addRule(), 'z2-primary')
            ]),
            E('div', { class: 'z2-graph-board' }, [
                this.ruleLane(doc),
                this.stepLane(items)
            ])
        );
        this.root.querySelectorAll('.z2-graph-chain').forEach((chain, index) => {
            chain.scrollTop = index === 1 && this.resetStepScroll ? 0 : old[index] || 0;
        });
        this.resetStepScroll = false;
    },

    isTemplate(rule) {
        return rule.lines.some(line => model.option(line)?.name === 'template');
    },

    selectRule(index) {
        this.rule = index;
        this.node = null;
        this.resetStepScroll = true;
        this.render();
    },

    ruleLane(doc) {
        const entries = [{
            index: -1, title: _('Инициализация'), type: 'global',
            label: _('Запуск'), value: _('Lua и общие параметры')
        }, ...doc.rules.map((rule, index) => {
            const template = this.isTemplate(rule);
            return {
                index, title: this.builder.ruleName(rule, index), type: template ? 'template' : 'rule',
                label: template ? _('Шаблон') : _('Профиль')
            };
        })];
        return E('section', { class: 'z2-graph-lane' }, [
            E('div', { class: 'z2-graph-lane-head' }, [
                E('h4', {}, [_('Приоритет правил')]),
                E('small', {}, [_('Выбор первого подходящего профиля')])
            ]),
            this.chain('rule', _('Узлы правил'), entries, this.rule, index => this.selectRule(index))
        ]);
    },

    stepLane(items) {
        const global = this.rule === -1;
        const title = global ? _('Инициализация') : this.builder.ruleName(this.builder.doc.rules[this.rule], this.rule);
        const options = global ? startOptions : ruleOptions;
        const select = E('select', { class: 'z2-input', 'aria-label': _('Тип нового шага') },
            options.map(name => E('option', { value: name }, [quick[name]])));
        const entries = items.flatMap((line, index) => line.trim() ? [{ index, ...stepInfo(line) }] : []);
        return E('section', { class: 'z2-graph-lane' }, [
            E('div', { class: 'z2-graph-lane-head' }, [
                E('h4', {}, [title]),
                E('small', {}, [_('Шаги выбранного узла')])
            ]),
            this.chain('step', _('Узлы шагов'), entries, this.node, index => {
                this.node = this.node === index ? null : index;
                this.render();
                this.root.querySelector('.z2-graph-node[data-lane="step"][data-index="' + index + '"] button').focus();
            }),
            E('div', { class: 'z2-graph-tools' }, [
                E('div', { class: 'z2-graph-add' }, [select,
                    control(_('Добавить шаг'), () => {
                        items.push('--' + select.value + '=');
                        this.node = items.length - 1;
                        this.builder.commit(true);
                        const chain = this.root.querySelector('[data-chain="step"]');
                        chain.scrollTop = chain.scrollHeight;
                    }, 'z2-primary')
                ]),
                this.inspector(items)
            ])
        ]);
    },

    chain(lane, label, entries, selected, select) {
        const children = entries.map((item, order) => {
            const next = entries[order + 1];
            const active = selected === item.index;
            const connected = next?.index === selected || active;
            const canDrag = item.index >= 0;
            const number = lane === 'rule' ? (canDrag ? item.index + 1 : '↳') : order + 1;
            const node = E('div', {
                class: 'z2-graph-node', 'data-kind': item.type, 'data-lane': lane,
                'data-index': item.index, 'data-selected': String(active)
            }, [
                order > 0 ? E('span', { class: 'z2-graph-port z2-graph-in', 'aria-hidden': 'true' }) : '',
                E('div', { class: 'z2-graph-card' }, [
                    canDrag ? this.handle(lane, item.index, item.title) : '',
                    E('button', { type: 'button', class: 'z2-graph-select', 'aria-pressed': String(active),
                        click: () => select(item.index)
                    }, [
                        E('small', {}, [String(number) + ' · ' + (item.label || kinds[item.type])]),
                        E('strong', {}, [item.title]),
                        item.value ? E('code', {}, [item.value]) : ''
                    ])
                ]),
                next ? E('span', { class: 'z2-graph-port z2-graph-out', 'aria-hidden': 'true' }) : ''
            ]);
            if (canDrag) this.dropZone(node, lane, y => {
                const rect = node.getBoundingClientRect();
                return item.index + Number(y > rect.top + rect.height / 2);
            });
            const gap = next ? E('div', { class: 'z2-graph-wire', 'aria-hidden': 'true' }, [cable(order, connected)]) : null;
            if (gap) this.dropZone(gap, lane, () => next.index);
            return E('li', {
                class: 'z2-graph-position', 'data-offset': order % 2 === 0 ? 'left' : 'right'
            }, [node, gap || '']);
        });
        if (!entries.length) children.push(E('li', { class: 'z2-graph-empty' }, [_('Добавьте первый шаг.')]));
        return E('ol', { class: 'z2-graph-chain', 'data-chain': lane, 'aria-label': label }, children);
    },

    handle(lane, index, title) {
        const handle = E('span', {
            class: 'z2-graph-grip', 'aria-hidden': 'true',
            title: _('Перетащить: %s').format(title)
        }, ['⠿']);
        handle.addEventListener('pointerdown', event => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            this.clearDrag();
            this.drag = { lane, index, id: event.pointerId, x: event.clientX, y: event.clientY, title };
            handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', event => {
            const drag = this.drag;
            if (drag?.id !== event.pointerId) return;
            if (!drag.ghost && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
            drag.x = event.clientX;
            drag.y = event.clientY;
            if (!drag.ghost) {
                this.root.dataset.dragLane = lane;
                const origin = handle.closest('.z2-graph-node');
                origin.dataset.dragging = 'true';
                drag.origin = origin;
                drag.ghost = E('div', { class: 'z2-graph-ghost', 'aria-hidden': 'true' }, [title]);
                document.body.append(drag.ghost);
                this.dragFrame();
            }
            this.showDrop();
        });
        handle.addEventListener('pointerup', event => {
            const drag = this.drag;
            if (drag?.id !== event.pointerId) return;
            const zone = drag.ghost ? this.zoneAt(event.clientX, event.clientY) : null;
            const before = zone ? this.dropZones.get(zone)(event.clientY) : null;
            this.clearDrag();
            if (before !== null) this.reorder(lane, index, before);
        });
        for (const type of ['pointercancel', 'lostpointercapture']) {
            handle.addEventListener(type, event => {
                if (this.drag?.id === event.pointerId) this.clearDrag();
            });
        }
        return handle;
    },

    dropZone(zone, lane, slot) {
        zone.dataset.dropLane = lane;
        this.dropZones.set(zone, slot);
    },

    zoneAt(x, y) {
        return document.elementFromPoint(x, y)?.closest('[data-drop-lane="' + this.drag.lane + '"]');
    },

    showDrop() {
        const drag = this.drag;
        drag.ghost.style.transform = 'translate(' + (drag.x + 12) + 'px,' + (drag.y + 12) + 'px)';
        const zone = this.zoneAt(drag.x, drag.y);
        if (this.hover && this.hover !== zone) delete this.hover.dataset.drop;
        this.hover = zone;
        if (!zone) return;
        const index = zone.dataset.index;
        zone.dataset.drop = index === undefined ? 'link' :
            this.dropZones.get(zone)(drag.y) === Number(index) ? 'before' : 'after';
    },

    dragFrame() {
        const drag = this.drag;
        drag.frame = requestAnimationFrame(() => {
            const chain = document.elementFromPoint(drag.x, drag.y)
                ?.closest('[data-chain="' + drag.lane + '"]');
            if (chain) {
                const rect = chain.getBoundingClientRect();
                const margin = 30;
                const distance = Math.min(drag.y - rect.top, rect.bottom - drag.y);
                if (distance < margin) {
                    const direction = drag.y < (rect.top + rect.bottom) / 2 ? -1 : 1;
                    chain.scrollTop += direction * Math.ceil((margin - distance) / 3);
                    this.showDrop();
                }
            }
            this.dragFrame();
        });
    },

    clearDrag() {
        if (this.drag?.ghost) {
            cancelAnimationFrame(this.drag.frame);
            this.drag.ghost.remove();
            delete this.drag.origin.dataset.dragging;
        }
        if (this.hover) delete this.hover.dataset.drop;
        if (this.root) delete this.root.dataset.dragLane;
        this.hover = this.drag = null;
    },

    reorder(lane, from, before) {
        const rules = lane === 'rule';
        const items = rules ? this.builder.doc.rules : this.selectedItems();
        const to = before > from ? before - 1 : before;
        if (from === to || from < 0 || from >= items.length || to < 0 || to >= items.length) return;
        items.splice(to, 0, items.splice(from, 1)[0]);
        if (rules) {
            if (this.rule !== from) this.node = null;
            this.rule = to;
        } else {
            this.node = to;
        }
        this.builder.commit(true);
    },

    inspector(items) {
        const actions = this.rule < 0 ? null : E('div', { class: 'z2-builder-reorder z2-graph-profile-actions' }, [
            control('↑', () => this.moveRule(-1), '', { disabled: this.rule === 0 || null, 'aria-label': _('Поднять правило') }),
            control('↓', () => this.moveRule(1), '', {
                disabled: this.rule === this.builder.doc.rules.length - 1 || null, 'aria-label': _('Опустить правило')
            }),
            control(_('Удалить правило'), () => {
                const rules = this.builder.doc.rules;
                rules.splice(this.rule, 1);
                this.rule = Math.min(this.rule, rules.length - 1);
                this.node = null;
                this.builder.commit(true);
            }, '', { 'aria-label': _('Удалить выбранное правило') })
        ]);
        if (this.node === null) return E('div', { class: 'z2-graph-inspector' }, [
            E('small', {}, [_('Выберите узел, чтобы открыть его параметры.')]), actions || ''
        ]);
        const index = this.node;
        const card = () => this.root.querySelector('.z2-graph-node[data-lane="step"][data-index="' + index + '"]');
        const row = this.builder.row(items, index, {
            changed: () => {
                const node = card();
                const info = stepInfo(items[index]);
                node.querySelector('strong').textContent = info.title;
                let value = node.querySelector('code');
                if (!value) {
                    value = E('code');
                    node.querySelector('.z2-graph-select').append(value);
                }
                value.textContent = info.value || '';
                value.hidden = !info.value;
            },
            move: by => {
                if (index + by < 0 || index + by >= items.length) return;
                this.node = index + by;
                this.builder.move(items, index, by);
            },
            remove: () => {
                items.splice(index, 1);
                this.node = null;
                this.builder.commit(true);
            }
        });
        return E('div', { class: 'z2-graph-inspector' }, [
            E('span', { class: 'z2-caption' }, [_('Параметры шага')]),
            row ? E('ol', { class: 'z2-builder-rows' }, [row]) : '', actions || ''
        ]);
    },

    addRule() {
        const rules = this.builder.doc.rules;
        let number = rules.length + 1;
        const names = new Set(rules.map((rule, index) => this.builder.ruleName(rule, index)));
        while (names.has('rule-' + number)) number++;
        this.rule = rules.length;
        rules.push({ marker: null, lines: ['--name=rule-' + number] });
        this.node = null;
        this.resetStepScroll = true;
        this.builder.commit(true);
        const chain = this.root.querySelector('[data-chain="rule"]');
        chain.scrollTop = chain.scrollHeight;
    },

    moveRule(by) {
        this.reorder('rule', this.rule, this.rule + (by > 0 ? 2 : -1));
    }
});
