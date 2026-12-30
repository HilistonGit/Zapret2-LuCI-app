'use strict';
'require baseclass';
'require rpc';
'require ui';
'require zapret2.builder as builder';

const method = (name, params = []) => rpc.declare({
    object: 'luci.zapret2.editor', method: name, params, reject: true, expect: { '': {} }
});
const catalog = method('catalog');
const getDraft = method('get_draft', ['id', 'source']);
const save = method('save_draft', ['id', 'raw', 'lua', 'service']);
const validate = method('validate', ['id']);
const activate = method('activate', ['id']);
const getList = method('get_list', ['path']);
const applyList = method('apply_list', ['path', 'text', 'revision']);

const gameGroups = [
    ['guard', 'Античиты', ['battleye.com', 'easyanticheat.net', 'easy.ac', 'faceit.com']],
    ['gaijin', 'War Thunder · Gaijin', ['gaijin.net', 'gaijinent.com', 'warthunder.com', 'warthunder.ru']],
    ['steam', 'Steam · Valve', ['steampowered.com', 'steamcontent.com', 'steamserver.net', 'steamstatic.com', 'valvesoftware.com']],
    ['epic', 'Epic Games', ['epicgames.com', 'epicgames.dev', 'epicgamescdn.com', 'unrealengine.com']],
    ['riot', 'Riot Games', ['riotgames.com', 'riotcdn.net', 'playvalorant.com', 'leagueoflegends.com']],
    ['blizzard', 'Battle.net', ['battle.net', 'blizzard.com', 'blzstatic.com']],
    ['ea', 'EA · Ubisoft', ['ea.com', 'origin.com', 'ubisoft.com', 'ubi.com']],
    ['rockstar', 'Rockstar Games', ['rockstargames.com', 'rsg.sc']]
];

function gamePlan(raw, selection) {
    const lines = raw.replace(/\r/g, '').split('\n');
    const manual = [], enabled = new Set(), owned = [];
    let group;
    for (const line of lines) {
        const match = /^# luci-z2-game (begin|end) ([a-z]+)$/.exec(line);
        if (match) {
            const item = gameGroups.find(g => g[0] === match[2]);
            if (!item || (match[1] === 'begin' ? group || enabled.has(item[0]) : group !== item))
                throw new Error(_('Проверьте границы игровых блоков в редакторе списка.'));
            group = match[1] === 'begin' ? item : null;
            enabled.add(item[0]);
        } else if (line.trim().startsWith('# luci-z2-game')) {
            throw new Error(_('Повреждена метка игрового фильтра.'));
        } else if (group && group[2].includes(line)) owned.push(line);
        else manual.push(line);
    }
    if (group) throw new Error(_('Не закрыт блок игрового фильтра.'));
    const selected = selection || enabled;
    const existing = new Set(manual.map(l => l.split('#')[0].trim().toLowerCase()));
    const next = [];
    for (const [id, , domains] of gameGroups) {
        if (!selected.has(id)) continue;
        manual.push('# luci-z2-game begin ' + id);
        for (const domain of domains) {
            if (existing.has(domain)) continue;
            existing.add(domain);
            manual.push(domain);
            next.push(domain);
        }
        manual.push('# luci-z2-game end ' + id);
    }
    return { enabled, text: manual.join('\n'), added: next.filter(x => !owned.includes(x)),
        removed: owned.filter(x => !next.includes(x)) };
}

function button(text, fn, primary) {
    return E('button', { type: 'button', class: 'z2-button ' + (primary ? 'z2-primary' : ''), click: fn }, [text]);
}

function textarea(label, lines) {
    return E('textarea', { class: 'z2-input z2-editor-text', rows: lines, spellcheck: 'false',
        'aria-label': label });
}

function field(title, controls) {
    return E('section', { class: 'z2-edit-section' }, [E('h3', {}, [title]), ...controls]);
}

return baseclass.extend({
    create(owner) {
        this.owner = owner;
        this.busy = false;
        this.request = false;
        this.waiting = false;
        this.source = E('select', { class: 'z2-input', 'aria-label': _('Стратегия или черновик') });
        this.name = E('input', { class: 'z2-input', maxlength: 32, 'aria-label': _('Имя черновика'),
            placeholder: 'youtube-alt' });
        this.raw = textarea(_('Аргументы nfqws2'), 14);
        this.lua = textarea(_('Lua скрипт'), 9);
        this.service = textarea(_('Переменные OpenWrt'), 6);
        this.service.placeholder = 'NFQWS2_PORTS_TCP=80,443\nNFQWS2_TCP_PKT_OUT=20\nDISABLE_IPV6=1';
        this.builder = builder;
        this.builderNode = this.builder.create(this.raw, owner);
        this.active = E('code', { class: 'z2-path' });
        this.result = E('p', { class: 'z2-release-result', role: 'status' });
        this.log = E('pre', { class: 'z2-entries' });
        this.logDetails = E('details', { class: 'z2-editor-log', hidden: true },
            [E('summary', {}, [_('Журнал проверки')]), this.log]);
        this.loadButton = button(_('Открыть'), () => this.open());
        this.saveButton = button(_('Сохранить черновик'), () => this.write());
        this.checkButton = button(_('Проверить'), () => this.execute(false));
        this.applyButton = button(_('Применить стратегию'), () => this.confirm(
            _('Переключить активную стратегию?'),
            _('Zapret2 перезапустится после проверки. Если служба не поднимет NFQUEUE, будет восстановлена предыдущая конфигурация.'),
            () => this.execute(true)), true);
        this.setDisabled();
        return E('article', { class: 'z2-card z2-edit' }, [
            E('h2', {}, [_('Стратегии')]),
            E('p', {}, [_('Откройте существующую стратегию или создайте черновик. Сохранение черновика не меняет трафик.')]),
            this.active,
            E('div', { class: 'z2-edit-toolbar' }, [this.source, this.loadButton, this.name]),
            field(_('Аргументы nfqws2'), [
                E('p', {}, [_('Все режимы редактируют один черновик. Параметры запуска procd задаёт OpenWrt.')]),
                this.builderNode
            ]),
            E('details', { class: 'z2-editor-extra' }, [
                E('summary', {}, [_('Lua и параметры OpenWrt')]),
                field(_('Lua скрипт'), [
                    E('p', {}, [_('Скрипт загружается при запуске этой стратегии. Пустое поле оставляет только Lua-файлы, указанные в аргументах.')]),
                    this.lua
                ]),
                field(_('Параметры OpenWrt'), [
                    E('p', {}, [_('Переопределения KEY=VALUE для портов, лимитов пакетов, IPv6, режима фильтрации и flow offload. Пустые поля наследуют основной конфиг.')]),
                    this.service
                ])
            ]),
            E('div', { class: 'z2-actions' }, [this.saveButton, this.checkButton, this.applyButton]),
            this.result,
            this.logDetails
        ]);
    },

    setDisabled() {
        const locked = !this.owner.writable || this.busy || this.request || this.waiting;
        this.loadButton.disabled = this.request;
        this.saveButton.disabled = this.checkButton.disabled = this.applyButton.disabled = locked;
    },

    status(text, type) {
        this.result.textContent = text || '';
        this.result.dataset.type = type || '';
    },

    refresh() {
        this.builder.fetchHelp();
        if (this.refreshing) return this.refreshing;
        this.refreshing = catalog().then(data => {
            this.active.textContent = data.active || _('Активный файл не определён');
            const selected = this.source.value;
            const options = [E('option', { value: '' }, [_('Новый черновик')])];
            for (const id of data.drafts || []) options.push(E('option', { value: 'draft:' + id }, [_('Черновик: ') + id]));
            for (const path of new Set(data.sources || [])) options.push(E('option', { value: 'file:' + path }, [
                path === data.active ? _('Активная: ') + path : path
            ]));
            this.source.replaceChildren(...options);
            if (options.some(node => node.value === selected)) this.source.value = selected;
            this.busy = !!data.busy;
            if (data.message) this.status(data.message, data.phase);
            this.log.textContent = data.log || '';
            this.logDetails.hidden = !data.log;
            if (this.waiting && !data.busy) {
                this.waiting = false;
                this.owner.notify(data.message || _('Операция завершена.'), data.phase === 'success' ? 'ok' : 'error');
                this.owner.detailsKey = undefined;
                if (['profile', 'lists'].includes(this.owner.currentTab)) this.owner.loadDetails(true);
            }
            this.setDisabled();
        }).catch(() => this.status(_('Не удалось получить каталог стратегий.'), 'error'))
            .finally(() => { this.refreshing = null; });
        return this.refreshing;
    },

    tick(data) {
        const busy = !!data?.busy;
        if (this.waiting || (this.owner.currentTab === 'strategies' && busy !== this.busy)) this.refresh();
    },

    open() {
        const target = this.source.value;
        if (!target) {
            this.name.value = this.raw.value = this.lua.value = this.service.value = '';
            this.builder.reload();
            this.status(_('Новый черновик.'));
            return Promise.resolve();
        }
        const file = target.startsWith('file:');
        this.request = true;
        this.setDisabled();
        return getDraft(file ? '' : target.slice(6), file ? target.slice(5) : '').then(data => {
            if (!data.ok) throw new Error(data.message);
            this.name.value = file ? '' : data.id;
            this.raw.value = data.raw || '';
            this.lua.value = data.lua || '';
            this.service.value = data.service || '';
            this.builder.reload();
            this.status(file ? _('Загружена копия. Задайте имя черновика.') : _('Черновик открыт.'));
        }).catch(error => this.status(error.message, 'error')).finally(() => {
            this.request = false;
            this.setDisabled();
        });
    },

    saveCurrent() {
        return save(this.name.value.trim(), this.raw.value, this.lua.value, this.service.value).then(data => {
            if (!data.ok) throw new Error(data.message);
            return data;
        });
    },

    write() {
        this.request = true;
        this.setDisabled();
        return this.saveCurrent().then(data => this.refresh().then(() => {
            this.source.value = 'draft:' + this.name.value.trim();
            this.status(data.message, 'success');
        })).catch(error => this.status(error.message, 'error')).finally(() => {
            this.request = false;
            this.setDisabled();
        });
    },

    execute(apply) {
        if (this.request || this.waiting || !this.owner.writable) return Promise.resolve();
        this.request = true;
        this.setDisabled();
        return this.saveCurrent()
            .then(() => (apply ? activate : validate)(this.name.value.trim()))
            .then(data => this.handleQueued(data))
            .catch(error => this.status(error.message, 'error')).finally(() => {
                this.request = false;
                this.setDisabled();
            });
    },

    handleQueued(data) {
        if (!data.ok) throw new Error(data.message);
        this.waiting = true;
        this.status(data.message);
        this.owner.notify(data.message);
        return this.refresh();
    },

    confirm(title, detail, action) {
        ui.showModal(title, [
            E('p', {}, [detail]),
            E('div', { class: 'right' }, [
                button(_('Отмена'), () => ui.hideModal()), ' ',
                button(_('Применить'), () => { ui.hideModal(); return action(); }, true)
            ])
        ]);
    },

    gameFilter(list) {
        return getList(list.path).then(data => {
            if (!data.ok) throw new Error(data.message);
            const initial = gamePlan(data.text).enabled;
            const selected = new Set(initial);
            const grid = E('div', { class: 'z2-game-grid' });
            const summary = E('p', { role: 'status' });
            const preview = E('pre', { class: 'z2-game-preview' });
            let plan;
            const apply = button(_('Проверить и применить'), async () => {
                apply.disabled = true;
                try {
                    const result = await applyList(list.path, plan.text, data.revision);
                    if (!result.ok) throw new Error(result.message);
                    ui.hideModal();
                    this.handleQueued(result);
                } catch (error) {
                    summary.textContent = error.message;
                    apply.disabled = false;
                }
            }, true);
            const update = () => {
                plan = gamePlan(data.text, selected);
                apply.disabled = gameGroups.every(([id]) => initial.has(id) === selected.has(id));
                summary.textContent = _('Групп выбрано: ') + selected.size + '   ·   +' + plan.added.length + '   −' + plan.removed.length;
                preview.textContent = [...plan.added.map(d => '+ ' + d), ...plan.removed.map(d => '− ' + d)].join('\n') ||
                    _('Изменений доменов нет. Совпадающие ручные записи сохраняются.');
            };
            const boxes = [];
            for (const [id, name, domains] of gameGroups) {
                const box = E('input', { type: 'checkbox' });
                boxes.push(box);
                box.checked = selected.has(id);
                box.onchange = () => { if (box.checked) selected.add(id); else selected.delete(id); update(); };
                grid.append(E('label', {}, [box, E('span', {}, [E('strong', {}, [name]), E('small', {}, [domains.join(' · ')])])]));
            }
            const toggle = on => { boxes.forEach(b => { b.checked = on; b.onchange(); }); };
            update();
            ui.showModal(_('Игровой фильтр'), [
                E('p', {}, [_('Исключить домены и поддомены из правил, использующих этот список. Работает для распознанных имён, включая TLS на порту 443. Не охватывает произвольный UDP и соединения без имени.')]),
                E('code', {}, [list.path]),
                E('div', { class: 'z2-game-actions' }, [button(_('Выбрать все'), () => toggle(true)), button(_('Снять все'), () => toggle(false))]),
                grid, summary, preview,
                E('p', {}, [_('Ручные исключения сохранятся. После проверки и резервного копирования Zapret2 кратковременно перезапустится.')]),
                E('div', { class: 'right' }, [button(_('Отмена'), () => ui.hideModal()), ' ', apply])
            ]);
        }).catch(error => this.owner.notify(error.message, 'error'));
    },

    editList(list) {
        return getList(list.path).then(data => {
            if (!data.ok) throw new Error(data.message);
            const text = textarea(_('Содержимое списка'), 14);
            text.value = data.text;
            const feedback = E('p', { role: 'status' });
            const apply = button(_('Проверить и применить'), () => {
                apply.disabled = true;
                return applyList(list.path, text.value, data.revision).then(result => {
                    if (!result.ok) throw new Error(result.message);
                    ui.hideModal();
                    return this.handleQueued(result);
                }).catch(error => {
                    feedback.textContent = error.message;
                    apply.disabled = false;
                });
            }, true);
            ui.showModal(list.name, [
                E('p', {}, [_('Одна запись на строку. Перед применением будет создана резервная копия, затем служба кратковременно перезапустится.')]),
                text, feedback,
                E('div', { class: 'right' }, [button(_('Отмена'), () => ui.hideModal()), ' ', apply])
            ]);
        }).catch(error => this.owner.notify(error.message, 'error'));
    }
});
