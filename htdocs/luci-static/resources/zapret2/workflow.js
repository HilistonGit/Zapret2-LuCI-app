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

return baseclass.extend({
    create(builder) {
        this.builder = builder;
        this.root = E('div', { class: 'z2-flow' });
        this.reset();
        return this.root;
    },

    reset() {
        this.rule = undefined;
        this.node = null;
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
            const working = doc.rules.findIndex(rule => !this.isTemplate(rule));
            this.rule = working >= 0 ? working : doc.rules.length ? 0 : -1;
            this.node = null;
        }
        this.root.replaceChildren(
            E('div', { class: 'z2-flow-lead' }, [
                E('div', {}, [
                    E('h3', {}, [_('Маршрут обработки')]),
                    E('p', {}, [_('Выберите правило слева. Шаги выполняются сверху вниз.')])
                ]),
                control(_('Добавить правило'), () => this.addRule(), 'z2-primary')
            ]),
            E('div', { class: 'z2-flow-layout' }, [
                this.navigator(doc), this.canvas(doc)
            ])
        );
    },

    isTemplate(rule) {
        return rule.lines.some(line => model.option(line)?.name === 'template');
    },

    selectRule(index) {
        this.rule = index;
        this.node = null;
        this.render();
    },

    navigator(doc) {
        const list = E('nav', { class: 'z2-flow-nav', 'aria-label': _('Маршрут правил') }, [
            E('span', { class: 'z2-caption' }, [_('Порядок выбора')]),
            this.navButton(-1, '↳', _('Инициализация'), _('Lua и общие параметры'), 'global'),
            ...doc.rules.map((rule, index) => this.navButton(index, String(index + 1),
                this.builder.ruleName(rule, index), this.isTemplate(rule) ? _('Шаблон') :
                    _('Фильтры и действия'), this.isTemplate(rule) ? 'template' : 'rule'))
        ]);
        if (!doc.rules.length) list.append(E('small', { class: 'z2-caption' }, [_('В черновике пока нет правил.')]));
        return list;
    },

    navButton(index, number, name, note, type) {
        return E('button', { type: 'button', class: 'z2-flow-nav-button', 'data-kind': type,
            'aria-current': this.rule === index ? 'step' : null,
            click: () => this.selectRule(index) }, [
            E('span', { class: 'z2-flow-nav-number', 'aria-hidden': 'true' }, [number]),
            E('span', { class: 'z2-flow-nav-label' }, [E('strong', {}, [name]), E('small', {}, [note])])
        ]);
    },

    canvas(doc) {
        const global = this.rule === -1;
        const rule = doc.rules[this.rule];
        const items = this.selectedItems() || [];
        if (this.node !== null && this.node >= items.length) this.node = null;
        const options = global ? startOptions : ruleOptions;
        const select = E('select', { class: 'z2-input', 'aria-label': _('Тип нового шага') },
            options.map(name => E('option', { value: name }, [quick[name]])));
        const activeSteps = items.map((line, index) => ({ line, index })).filter(item => item.line.trim());
        const nodes = E('ol', { class: 'z2-flow-chain' }, activeSteps.map(({ line, index }, order) =>
            this.step(line, index, order + 1, items)));
        if (!activeSteps.length) nodes.append(E('li', { class: 'z2-empty' }, [_('Добавьте первый шаг.')]));

        return E('section', { class: 'z2-flow-canvas' }, [
            E('div', { class: 'z2-flow-canvas-head' }, [
                E('div', {}, [
                    E('span', { class: 'z2-caption' }, [global ? _('Старт') : this.isTemplate(rule) ? _('Шаблон') : _('Правило %s').format(this.rule + 1)]),
                    E('h3', {}, [global ? _('Инициализация') : this.builder.ruleName(rule, this.rule)])
                ]),
                global ? '' : E('div', { class: 'z2-flow-rule-actions' }, [
                    control('↑', () => this.moveRule(-1), '', {
                        disabled: this.rule === 0 || null, 'aria-label': _('Поднять правило')
                    }),
                    control('↓', () => this.moveRule(1), '', {
                        disabled: this.rule === doc.rules.length - 1 || null, 'aria-label': _('Опустить правило')
                    }),
                    control(_('Удалить'), () => {
                        doc.rules.splice(this.rule, 1);
                        this.rule = Math.min(this.rule, doc.rules.length - 1);
                        this.node = null;
                        this.builder.commit(true);
                    }, '', { 'aria-label': _('Удалить выбранное правило') })
                ])
            ]),
            nodes,
            E('div', { class: 'z2-flow-add' }, [select,
                control(_('Добавить шаг'), () => {
                    items.push('--' + select.value + '=');
                    this.node = items.length - 1;
                    this.builder.commit(true);
                }, 'z2-primary')
            ]),
            E('small', { class: 'z2-caption' }, [_('Дополнительные параметры доступны в продвинутом режиме.')])
        ]);
    },

    step(line, index, number, items) {
        const info = stepInfo(line);
        const editing = this.node === index;
        const toggle = E('button', {
            type: 'button', class: 'z2-flow-node-button', 'aria-expanded': String(editing),
            click: () => { this.node = editing ? null : index; this.render(); }
        }, [
            E('span', { class: 'z2-flow-node-number', 'aria-hidden': 'true' }, [String(number)]),
            E('span', { class: 'z2-flow-node-label' }, [
                E('small', {}, [kinds[info.type]]),
                E('strong', {}, [info.title]),
                info.value ? E('code', {}, [info.value]) : ''
            ]),
            E('span', { class: 'z2-flow-node-chevron', 'aria-hidden': 'true' }, [editing ? '−' : '+'])
        ]);
        const children = [toggle];
        if (editing) {
            const update = () => {
                const fresh = stepInfo(items[index]);
                toggle.querySelector('strong').textContent = fresh.title;
                let value = toggle.querySelector('code');
                if (!value) {
                    value = E('code');
                    toggle.querySelector('.z2-flow-node-label').append(value);
                }
                value.textContent = fresh.value || '';
                value.hidden = !fresh.value;
            };
            const row = this.builder.row(items, index, {
                changed: update,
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
            if (row) children.push(E('ol', { class: 'z2-builder-rows z2-flow-inspector' }, [row]));
        }
        return E('li', { class: 'z2-flow-node', 'data-kind': info.type }, children);
    },

    addRule() {
        const rules = this.builder.doc.rules;
        let number = rules.length + 1;
        const names = new Set(rules.map((rule, index) => this.builder.ruleName(rule, index)));
        while (names.has('rule-' + number)) number++;
        this.rule = rules.length;
        rules.push({ marker: null, lines: ['--name=rule-' + number] });
        this.node = null;
        this.builder.commit(true);
    },

    moveRule(by) {
        const previous = this.rule;
        const next = previous + by;
        const rules = this.builder.doc.rules;
        if (next < 0 || next >= rules.length) return;
        this.rule = next;
        this.builder.move(rules, previous, by);
    }
});
