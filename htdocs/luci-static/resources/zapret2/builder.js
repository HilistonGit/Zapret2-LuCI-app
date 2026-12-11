'use strict';
'require baseclass';
'require rpc';
'require zapret2.strategy-model as model';
'require zapret2.lua-catalog as luaCatalog';
'require zapret2.workflow as workflow';
'require zapret2.script-library as scriptLibrary';

const schema = rpc.declare({
    object: 'luci.zapret2.editor', method: 'parameter_help', expect: { '': {} }, reject: true
});
const manual = 'https://github.com/bol-van/zapret2/blob/v1.0.8/docs/manual.en.md#full-list-of-options';

const hints = {
    'name': _('Имя профиля. На условия сопоставления не влияет.'),
    'template': _('Шаблон для импорта в другие профили. Сам по себе не выбирается для трафика.'),
    'import': _('Имя шаблона. Импорт добавляет списки и переопределяет ранее заданные скалярные параметры.'),
    'skip': _('Пропускает профиль при выборе правила.'),
    'cookie': _('Строка, доступная всем Lua-действиям этого профиля.'),
    'filter-tcp': _('TCP-порты и диапазоны через запятую. Поддерживаются * и отрицание ~.'),
    'filter-udp': _('UDP-порты и диапазоны через запятую. Поддерживаются * и отрицание ~.'),
    'filter-l3': _('Версия IP для выбора профиля.'),
    'filter-l7': _('Протоколы приложения через запятую. Профиль может быть выбран заново, когда протокол определится.'),
    'filter-icmp': _('Типы ICMP и необязательные коды через двоеточие.'),
    'filter-ipp': _('Номера IP-протоколов. Для TCP, UDP и ICMP используются отдельные фильтры.'),
    'hostlist': _('Путь к файлу доменов для включения.'),
    'hostlist-domains': _('Домены для включения через запятую.'),
    'hostlist-exclude': _('Путь к файлу доменов для исключения.'),
    'hostlist-exclude-domains': _('Домены для исключения через запятую.'),
    'hostlist-auto': _('Путь к автоматически пополняемому списку доменов.'),
    'ipset': _('Путь к файлу IP-адресов или подсетей для включения.'),
    'ipset-ip': _('IP-адреса или подсети для включения через запятую.'),
    'ipset-exclude': _('Путь к файлу IP-адресов или подсетей для исключения.'),
    'ipset-exclude-ip': _('IP-адреса или подсети для исключения через запятую.'),
    'payload': _('Типы полезной нагрузки для следующих Lua-действий. Действует до следующего --payload.'),
    'in-range': _('Ограничение следующих Lua-действий по позиции во входящем потоке.'),
    'out-range': _('Ограничение следующих Lua-действий по позиции в исходящем потоке.'),
    'lua-desync': _('Вызов функции Lua при обработке подходящего пакета. Действия выполняются сверху вниз.'),
    'lua-init': _('Lua-код или @путь к файлу. Выполняется один раз при запуске. @luci-script подключает текст из поля Lua в этом месте.'),
    'blob': _('Имя и источник бинарных данных для Lua. Например, имя:@путь или имя:0xHEX.'),
    'ipcache-hostname': _('Кэшировать имена хостов по IP для раннего выбора профиля.')
};
const labels = {
    filter: _('Фильтр'), scope: _('Область действия'), action: _('Действие Lua'),
    profile: _('Профиль'), global: _('Запуск'), custom: _('Параметр')
};
const builtIn = Object.keys(hints);

function button(label, click, attrs = {}) {
    return E('button', { type: 'button', class: 'z2-button', click, ...attrs }, [label]);
}
function input(label, value, change) {
    return E('input', { type: 'text', class: 'z2-input', spellcheck: 'false',
        'aria-label': label, value, input: event => change(event.target.value) });
}
function hint(text) {
    return E('small', { class: 'z2-builder-hint' }, [text]);
}

return baseclass.extend({
    create(raw, owner) {
        this.raw = raw;
        this.openState = new WeakMap();
        this.help = {};
        this.mode = 'workflow';
        this.globalOpen = false;
        this.visual = E('div', { class: 'z2-builder', id: 'z2-mode-visual' });
        this.text = E('div', { class: 'z2-raw-panel', id: 'z2-mode-text' }, [
            E('p', {}, [_('Здесь доступен исходный формат nfqws2. Переход между режимами сам по себе не меняет текст.')]),
            raw
        ]);
        this.workflow = workflow;
        this.library = scriptLibrary;
        const flowPanel = E('div', { id: 'z2-mode-workflow' }, [this.workflow.create(this)]);
        const libraryPanel = E('div', { id: 'z2-mode-library' }, [this.library.create(this, owner)]);
        this.panels = { workflow: flowPanel, visual: this.visual, text: this.text, library: libraryPanel };
        this.modeButtons = {};
        const names = { workflow: _('Базовый'), visual: _('Продвинутый'), text: _('Текст'), library: _('Lua-файлы') };
        for (const [mode, title] of Object.entries(names)) {
            this.modeButtons[mode] = button(title, () => this.setMode(mode), { 'aria-controls': 'z2-mode-' + mode });
        }
        this.legend = E('div', { class: 'z2-builder-legend' }, ['filter', 'scope', 'action'].map(type =>
            E('span', { class: 'z2-builder-badge', 'data-kind': type }, [labels[type]])));
        const root = E('div', { class: 'z2-strategy-workspace' }, [
            E('div', { class: 'z2-builder-toolbar', role: 'group', 'aria-label': _('Режим редактора') }, Object.values(this.modeButtons)),
            this.legend, ...Object.values(this.panels)
        ]);
        this.setMode('workflow');
        return root;
    },

    fetchHelp() {
        if (this.helpPending || this.helpLoaded) return;
        this.helpPending = true;
        schema().then(data => {
            this.help = model.helpOptions(data.help || '');
            this.helpLoaded = true;
            if (this.mode === 'visual') this.render();
        }).catch(() => { /* Core hints and arbitrary option names remain available. */ })
            .finally(() => { this.helpPending = false; });
    },

    setMode(mode) {
        this.mode = mode;
        this.legend.hidden = mode !== 'visual';
        for (const id of Object.keys(this.panels)) {
            this.panels[id].hidden = id !== mode;
            this.modeButtons[id].setAttribute('aria-pressed', String(mode === id));
        }
        this.reload(false);
        if (mode === 'library') this.library.refresh();
    },

    reload(reset = true) {
        if (reset) this.workflow.reset();
        this.doc = model.parse(this.raw.value);
        this.render();
    },

    render() {
        if (this.mode === 'workflow') this.workflow.render();
        else if (this.mode === 'visual') this.renderAdvanced();
        else if (this.mode === 'library') this.library.renderOrder();
    },

    commit(render) {
        this.raw.value = model.serialize(this.doc);
        if (render) this.render();
    },

    move(items, index, by) {
        const to = index + by;
        if (to < 0 || to >= items.length) return;
        [items[index], items[to]] = [items[to], items[index]];
        this.commit(true);
    },

    moveButtons(items, index, description, events = {}) {
        return E('div', { class: 'z2-builder-reorder' }, [
            button('↑', () => events.move ? events.move(-1) : this.move(items, index, -1), {
                disabled: index === 0 || null, 'aria-label': _('Выше: ') + description, title: _('Переместить выше')
            }),
            button('↓', () => events.move ? events.move(1) : this.move(items, index, 1), {
                disabled: index === items.length - 1 || null, 'aria-label': _('Ниже: ') + description, title: _('Переместить ниже')
            }),
            button(_('Удалить'), () => {
                if (events.remove) return events.remove();
                items.splice(index, 1);
                this.commit(true);
            }, { 'aria-label': _('Удалить: ') + description })
        ]);
    },

    describe(name) {
        return hints[name] || this.help[name]?.description || _('Параметр установленной версии nfqws2 или расширения. Сверьте значение с документацией.');
    },

    luaField(item, set) {
        const action = model.luaParts(item.value || '');
        const remembered = new Map();
        const known = name => Object.hasOwn(luaCatalog.functions, name);
        const block = E('div', { class: 'z2-builder-lua z2-lua-catalog' });
        let manualMode = !known(action.fn);
        const sync = () => set(model.encodeLua(action));
        const getArg = key => action.args.find(arg => arg.key === key);
        const setArg = (key, value, present) => {
            const index = action.args.findIndex(arg => arg.key === key);
            if (!present) {
                if (index >= 0) action.args.splice(index, 1);
            } else if (index >= 0) {
                action.args[index].value = value;
            } else {
                action.args.push({ key, value });
            }
            sync();
        };

        const manualRows = (indices, selected) => [
            ...indices.map(index => {
                const arg = action.args[index];
                const generic = _('Значение передаётся в desync.arg. Двоеточие в значении запишите как \\:.');
                const helpFor = key => selected?.find(param => param.name === key)?.hint || generic;
                const explanation = hint(helpFor(arg.key));
                const value = input(_('Значение аргумента %s').format(index + 1), arg.value || '', text => {
                    arg.value = text;
                    sync();
                });
                value.disabled = arg.value === undefined;
                const bare = E('input', { type: 'checkbox', checked: arg.value === undefined || null,
                    change: event => {
                        arg.value = event.target.checked ? undefined : value.value;
                        value.disabled = event.target.checked;
                        sync();
                    }
                });
                return E('div', { class: 'z2-lua-arg' }, [
                    E('label', {}, [
                        E('span', {}, [_('Аргумент %s').format(index + 1)]),
                        input(_('Имя аргумента %s').format(index + 1), arg.key, key => {
                            arg.key = key;
                            explanation.textContent = helpFor(key);
                            sync();
                        })
                    ]),
                    E('label', {}, [E('span', {}, [_('Значение')]), value]),
                    E('label', { class: 'z2-lua-bare' }, [bare, ' ', _('Без значения')]),
                    button('×', () => { action.args.splice(index, 1); sync(); render(true); },
                        { 'aria-label': _('Удалить аргумент %s').format(index + 1) }),
                    explanation
                ]);
            }),
            button(_('Добавить аргумент вручную'), () => {
                action.args.push({ key: '', value: '' });
                sync();
                render(true);
            })
        ];

        const parameterField = param => {
            const current = getArg(param.name);
            if (param.type === 'flag') {
                const check = E('input', { type: 'checkbox', checked: current ? true : null,
                    'aria-label': param.name,
                    change: event => setArg(param.name, undefined, event.target.checked)
                });
                return E('div', { class: 'z2-lua-param' }, [
                    E('label', { class: 'z2-lua-param-flag' }, [check, E('code', {}, [param.name])]),
                    hint(param.hint)
                ]);
            }
            const value = input(param.name, current?.value || '', text => {
                if (param.type === 'both') setArg(param.name, text || undefined, true);
                else setArg(param.name, text, text !== '');
            });
            value.placeholder = _('Не задано');
            if (param.type === 'both') value.disabled = !current;
            const on = param.type === 'both' ? E('label', { class: 'z2-lua-param-flag' }, [
                E('input', { type: 'checkbox', checked: current ? true : null,
                    'aria-label': _('Передать %s').format(param.name),
                    change: event => {
                        value.disabled = !event.target.checked;
                        setArg(param.name, value.value || undefined, event.target.checked);
                    }
                }),
                E('code', {}, [param.name])
            ]) : null;

            return E('div', { class: 'z2-lua-param' }, [
                on || E('label', {}, [E('code', {}, [param.name]), value]),
                on ? value : '',
                hint(param.hint)
            ]);
        };

        const render = (openManual = false) => {
            const options = [E('option', { value: '' }, [_('Своя функция — ручной ввод')])];
            for (const [category, title] of Object.entries(luaCatalog.categories)) {
                options.push(E('optgroup', { label: title }, Object.keys(luaCatalog.functions)
                    .filter(name => luaCatalog.functions[name].category === category).sort()
                    .map(name => E('option', { value: name }, [name]))));
            }
            const menu = E('select', {
                class: 'z2-input', 'aria-label': _('Функция Lua из каталога'),
                change: event => {
                    const chosen = event.target.value;
                    if (chosen && chosen !== action.fn) {
                        remembered.set(action.fn, action.args);
                        action.fn = chosen;
                        action.args = remembered.get(chosen) || [];
                        sync();
                    }
                    manualMode = !chosen;
                    render();
                }
            }, options);
            menu.value = manualMode ? '' : action.fn;
            const controls = [E('label', {}, [E('span', {}, [_('Функция Lua')]), menu])];

            if (manualMode) {
                controls.push(E('label', {}, [
                    E('span', {}, [_('Имя функции')]),
                    input(_('Имя функции Lua'), action.fn, value => { action.fn = value; sync(); })
                ]));
                controls.push(hint(_('Укажите имя функции из подключённого Lua-файла. Аргументы передаются строками.')));
                controls.push(...manualRows(action.args.map((_, index) => index)));
            } else {
                const meta = luaCatalog.functions[action.fn];
                const groups = luaCatalog.groupsFor(action.fn);
                const params = groups.flatMap(group => group.params);
                const names = new Set(params.map(param => param.name));
                const first = new Set();
                const extra = action.args.flatMap((arg, index) => {
                    if (!names.has(arg.key) || first.has(arg.key)) return [index];
                    first.add(arg.key);
                    return [];
                });

                controls.push(E('div', { class: 'z2-lua-catalog-description' }, [
                    hint(meta.hint),
                    E('a', { href: luaCatalog.manual + action.fn, target: '_blank', rel: 'noopener noreferrer' },
                        [_('Документация v1.0.8')])
                ]));
                groups.forEach((group, index) => {
                    const fields = E('div', { class: 'z2-lua-param-grid' }, group.params.map(parameterField));
                    controls.push(index === 0 && meta.params.length ?
                        E('section', { class: 'z2-lua-param-group' }, [E('strong', {}, [group.title]), fields]) :
                        E('details', {
                            class: 'z2-lua-param-group',
                            open: group.params.some(param => getArg(param.name)) || null
                        }, [E('summary', {}, [group.title]), fields]));
                });
                if (!groups.length) controls.push(hint(_('У функции нет документированных параметров.')));
                controls.push(E('details', { class: 'z2-lua-param-group', open: openManual || !!extra.length || null },
                    [E('summary', {}, [_('Дополнительные аргументы')]), ...manualRows(extra, params)]));
            }

            block.replaceChildren(...controls);
        };

        render();
        return block;
    },

    row(items, index, events = {}) {
        const original = items[index];
        const item = model.option(original);
        if (!item) {
            if (!original.trim()) return null;
            return E('li', { class: 'z2-builder-row', 'data-kind': 'custom' }, [
                E('div', {}, [E('code', {}, [original]), hint(_('Эту строку можно изменить в текстовом режиме.'))]),
                this.moveButtons(items, index, _('Строка %s').format(index + 1), events)
            ]);
        }
        const type = model.kind(item.name);
        const set = value => {
            item.value = value;
            items[index] = model.encode(item);
            this.commit(false);
            if (events.changed) events.changed();
        };
        const value = input('--' + item.name, item.value || '', value => set(value));
        value.placeholder = this.help[item.name]?.syntax || _('Значение');
        if (item.value === undefined) value.disabled = true;
        const bare = E('input', { type: 'checkbox', checked: item.value === undefined || null,
            change: event => {
                value.disabled = event.target.checked;
                set(event.target.checked ? undefined : value.value);
            }
        });
        return E('li', { class: 'z2-builder-row', 'data-kind': type }, [
            E('div', { class: 'z2-builder-row-main' }, [
                E('div', { class: 'z2-builder-row-title' }, [
                    E('code', {}, ['--' + item.name]),
                    E('span', { class: 'z2-builder-badge', 'data-kind': type }, [labels[type]])
                ]),
                hint(this.describe(item.name)),
                type === 'action' ? this.luaField(item, set) :
                    E('div', { class: 'z2-value-row' }, [value, E('label', {}, [bare, ' ', _('Без значения')])])
            ]),
            this.moveButtons(items, index, '--' + item.name, events)
        ]);
    },

    addOption(items, global) {
        const ids = [...new Set([...builtIn, ...Object.keys(this.help)])]
            .filter(name => model.globals.has(name) === global && !model.managed.has(name)).sort();
        const id = 'z2-options-' + (++this.nextId);
        const select = E('input', { class: 'z2-input', list: id,
            'aria-label': global ? _('Новый общий параметр') : _('Новый параметр правила'),
            placeholder: _('Выберите или введите флаг') });
        const feedback = E('small', { class: 'z2-builder-hint', role: 'status' });
        const read = () => select.value.trim().replace(/^--/, '');
        select.addEventListener('input', () => {
            const name = read();
            feedback.textContent = name ? this.describe(name) : '';
        });
        const submit = () => {
            const name = read();
            if (!/^[a-zA-Z0-9][\w-]*$/.test(name) || model.managed.has(name)) {
                feedback.textContent = _('Введите имя флага. Параметры procd и --new заданы отдельно.');
                return;
            }
            if (model.globals.has(name) && !global) {
                feedback.textContent = _('Добавьте этот флаг в раздел общих параметров.');
                return;
            }
            const bare = ['skip', 'template', 'bind-fix4', 'bind-fix6'].includes(name);
            items.push('--' + name + (bare ? '' : '='));
            this.commit(true);
        };
        select.addEventListener('keydown', event => {
            if (event.key === 'Enter') { event.preventDefault(); submit(); }
        });
        return E('div', { class: 'z2-add-option' }, [
            select, E('datalist', { id }, ids.map(name => E('option', { value: '--' + name }))),
            button(_('Добавить параметр'), submit), feedback
        ]);
    },

    renderBlock(items, global) {
        return E('div', { class: 'z2-builder-card-body' }, [
            E('ol', { class: 'z2-builder-rows' }, items.map((_, i) => this.row(items, i)).filter(Boolean)),
            this.addOption(items, global)
        ]);
    },

    ruleName(rule, index) {
        const lastName = rule.lines.map(model.option).filter(item => item?.name === 'name').pop();
        return lastName?.value?.trim() || (rule.marker && model.option(rule.marker)?.value?.trim()) ||
            _('Правило %s').format(index + 1);
    },

    ruleCard(rule, index, firstWorking) {
        const isTemplate = rule.lines.some(line => model.option(line)?.name === 'template');
        const name = this.ruleName(rule, index);
        const kind = isTemplate ? _('Шаблон') : _('Правило %s').format(index + 1);
        const marker = rule.marker && model.option(rule.marker);
        const markerField = marker?.value !== undefined ? E('label', { class: 'z2-builder-marker' }, [
            E('span', {}, [_('Имя в --new')]),
            input(_('Имя правила из --new'), marker.value, value => {
                rule.marker = model.encode({ ...marker, value: value || undefined });
                this.commit(false);
            })
        ]) : '';
        const detail = E('details', {
            open: (this.openState.get(rule) ?? index === firstWorking) || null
        }, [
            E('summary', {}, [E('span', { class: 'z2-builder-badge' }, [kind]), E('strong', {}, [name])]),
            markerField,
            this.renderBlock(rule.lines, false)
        ]);
        detail.addEventListener('toggle', () => this.openState.set(rule, detail.open));
        return E('article', { class: 'z2-builder-card' }, [
            detail, this.moveButtons(this.doc.rules, index, name)
        ]);
    },

    renderAdvanced() {
        if (this.doc.blocked) {
            this.visual.replaceChildren(
                hint(_('Строки с продолжением или незакрытой кавычкой оставлены как есть. Измените их в текстовом режиме.')),
                button(_('Открыть текст'), () => this.setMode('text'))
            );
            return;
        }
        this.nextId = 0;
        const global = E('details', { open: this.globalOpen || null }, [
            E('summary', {}, [_('Общие параметры и файлы Lua')]),
            this.renderBlock(this.doc.global, true)
        ]);
        global.addEventListener('toggle', () => { this.globalOpen = global.open; });
        const firstWorking = this.doc.rules.findIndex(rule =>
            !rule.lines.some(line => model.option(line)?.name === 'template'));
        this.visual.replaceChildren(
            E('div', { class: 'z2-builder-card z2-builder-global' }, [global]),
            E('p', { class: 'z2-builder-order' }, [
                _('При совпадении выбирается первое подходящее правило. Внутри правила Lua-действия идут в порядке записи.')
            ]),
            ...this.doc.rules.map((rule, i) => this.ruleCard(rule, i, firstWorking)),
            button(_('Добавить правило'), () => {
                const rule = { marker: null, lines: ['--name=rule-' + (this.doc.rules.length + 1)] };
                this.openState.set(rule, true);
                this.doc.rules.push(rule);
                this.commit(true);
            }),
            E('a', { href: manual, target: '_blank', rel: 'noopener noreferrer', class: 'z2-builder-doc' },
                [_('Справочник параметров Zapret2')])
        );
    }
});
