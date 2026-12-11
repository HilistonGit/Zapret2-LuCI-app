'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

const status = rpc.declare({
    object: 'luci.zapret2',
    method: 'status',
    expect: { '': {} },
    reject: true
});

function command(method) {
    return rpc.declare({ object: 'luci.zapret2', method, expect: { '': {} }, reject: true });
}

const actions = {
    start: command('start'),
    stop: command('stop'),
    restart: command('restart'),
    enable: command('enable'),
    disable: command('disable'),
    check_release: command('check_release'),
    download: command('download'),
    apply_update: command('apply_update')
};

function metric(label, node) {
    return E('div', { class: 'z2-metric' }, [
        E('span', { class: 'z2-label' }, [label]), node
    ]);
}

return view.extend({
    load() {
        return status();
    },

    render(data) {
        this.writable = L.hasViewPermission();
        this.pending = false;
        this.fields = {};
        this.buttons = {};

        const field = (name, code) => {
            this.fields[name] = E(code ? 'code' : 'span', { class: 'z2-value' });
            return this.fields[name];
        };
        const button = (name, label, style) => {
            this.buttons[name] = E('button', {
                type: 'button',
                class: 'btn cbi-button ' + (style || ''),
                click: () => this.invoke(name)
            }, [label]);
            return this.buttons[name];
        };

        this.notice = E('p', { class: 'z2-message', role: 'status', 'aria-live': 'polite' });
        this.operation = E('p', { class: 'z2-message', role: 'status', 'aria-live': 'polite' });

        const page = E('div', { class: 'z2-page' }, [
            E('link', { rel: 'stylesheet', href: L.resource('zapret2/overview.css') }),
            E('h2', {}, [_('Zapret2')]),
            E('div', { class: 'z2-metrics' }, [
                metric(_('Служба'), field('running')),
                metric(_('Автозапуск'), field('enabled')),
                metric(_('WS'), field('ws')),
                metric(_('Версия'), field('version'))
            ]),
            E('section', { class: 'cbi-section z2-panel' }, [
                E('h3', {}, [_('Управление службой')]),
                E('p', { class: 'z2-profile' }, [_('Активный профиль'), ' ', field('profile', true)]),
                E('div', { class: 'z2-actions' }, [
                    button('start', _('Запустить'), 'cbi-button-action'),
                    button('restart', _('Перезапустить')),
                    button('stop', _('Остановить'), 'cbi-button-negative')
                ]),
                E('div', { class: 'z2-actions' }, [
                    button('enable', _('Включить автозапуск')),
                    button('disable', _('Отключить автозапуск'))
                ]),
                this.notice
            ]),
            E('section', { class: 'cbi-section z2-panel' }, [
                E('h3', {}, [_('Релизы и обновления')]),
                E('div', { class: 'z2-metrics' }, [
                    metric(_('Последний релиз'), field('latest')),
                    metric(_('Скачанный архив'), field('downloaded'))
                ]),
                E('p', {}, [_('Обновляется nfqws2. Профиль, Lua и списки остаются на роутере.')]),
                E('div', { class: 'z2-actions' }, [
                    button('check_release', _('Проверить версию')),
                    button('download', _('Скачать релиз')),
                    button('apply_update', _('Установить обновление'), 'cbi-button-action')
                ]),
                this.operation
            ])
        ]);

        this.showStatus(data);
        poll.add(() => this.refresh(), 3);
        return page;
    },

    showStatus(data) {
        const f = this.fields;
        this.data = data;
        f.running.textContent = !data.installed ? _('Не установлена') :
            (data.running ? _('Работает') : _('Остановлена'));
        f.running.dataset.state = data.running ? 'on' : 'off';
        f.enabled.textContent = data.enabled ? _('Включён') : _('Выключен');
        f.ws.textContent = data.ws == null ? _('Не определён') :
            (data.ws ? _('Включён') : _('Выключен'));
        f.version.textContent = data.version || '—';
        f.profile.textContent = data.profile || _('Из файла конфигурации');
        f.latest.textContent = data.latest || '—';
        f.downloaded.textContent = data.downloaded || '—';
        this.operation.textContent = data.busy ? (data.result || _('Операция выполняется…')) :
            (data.result || _('Сведения об обновлениях появятся здесь.'));
        this.updateButtons();
    },

    updateButtons() {
        const data = this.data;
        const blocked = !this.writable || this.pending || data.busy;
        const current = (data.version || '').match(/\bv\d+\.\d+\.\d+\b/);
        const available = {
            start: data.installed && !data.running,
            stop: data.running,
            restart: data.running,
            enable: data.installed && !data.enabled,
            disable: data.enabled,
            check_release: true,
            download: true,
            apply_update: data.running && data.downloaded && (!current || data.downloaded !== current[0])
        };
        Object.keys(this.buttons).forEach(name => {
            this.buttons[name].disabled = blocked || !available[name];
        });
    },

    refresh() {
        return status().then(data => this.showStatus(data)).catch(() => {
            this.notice.textContent = _('Не удалось обновить состояние службы.');
        });
    },

    invoke(name) {
        if (this.buttons[name].disabled)
            return Promise.resolve();

        if (name === 'apply_update') {
            ui.showModal(_('Установка обновления'), [
                E('p', {}, [_('Служба будет кратковременно перезапущена. Если запуск не удастся, приложение восстановит предыдущий бинарный файл.')]),
                E('div', { class: 'right' }, [
                    E('button', { type: 'button', class: 'btn', click: ui.hideModal }, [_('Отмена')]),
                    ' ',
                    E('button', { type: 'button', class: 'btn cbi-button cbi-button-action',
                        click: () => { ui.hideModal(); return this.run(name); }
                    }, [_('Установить')])
                ])
            ]);
            return Promise.resolve();
        }
        return this.run(name);
    },

    run(name) {
        if (this.pending || this.buttons[name].disabled)
            return Promise.resolve();

        this.pending = true;
        this.updateButtons();
        return actions[name]().then(result => {
            this.notice.textContent = result.message || (result.ok ? _('Готово') : _('Команда не выполнена'));
        }).catch(() => {
            this.notice.textContent = _('Вызов не выполнен. Проверьте права доступа и подключение к роутеру.');
        }).then(() => this.refresh()).finally(() => {
            this.pending = false;
            this.updateButtons();
        });
    },

    handleSaveApply: null,
    handleSave: null,
    handleReset: null
});
