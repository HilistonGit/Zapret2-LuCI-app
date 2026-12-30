'use strict';
'require view';
'require rpc';
'require poll';
'require ui';
'require zapret2.editor as strategyEditor';

const call = (method) => rpc.declare({
    object: 'luci.zapret2', method, expect: { '': {} }, reject: true
});
const getStatus = call('status');
const inspect = call('inspect');
const commands = Object.fromEntries([
    'start', 'stop', 'restart', 'enable', 'disable',
    'check_release', 'download', 'apply_update', 'install'
].map(method => [method, call(method)]));

const commandNames = {
    start: _('Запустить'), stop: _('Остановить'), restart: _('Перезапустить'),
    enable: _('Включить автозапуск'), disable: _('Отключить автозапуск'),
    check_release: _('Проверить версию'), download: _('Скачать релиз'),
    apply_update: _('Установить обновление'), install: _('Установить Zapret2')
};

const backendMessages = {
    'Operation started.': _('Операция запущена.'),
    'Service command completed.': _('Команда выполнена.'),
    'Service command failed. Check the system log.': _('Не удалось выполнить команду. Проверьте системный журнал.'),
    'Another operation is in progress.': _('Дождитесь завершения текущей операции.'),
    'Reading the official GitHub release…': _('Получаю данные релиза с GitHub…'),
    'Could not load the GitHub release.': _('Не удалось получить данные релиза с GitHub.'),
    'Checking the OpenWrt system…': _('Проверяю OpenWrt…'),
    'Selecting a compatible binary and preparing the stock profile…': _('Подбираю бинарник и готовлю стандартный профиль…'),
    'Installing OpenWrt prerequisites…': _('Проверяю и устанавливаю зависимости OpenWrt…'),
    'Registering and starting the Zapret2 service…': _('Регистрирую и запускаю службу Zapret2…'),
    'Existing Zapret2 files were found. Fresh installation was skipped.': _('Найдены файлы Zapret2. Первичная установка недоступна.'),
    'Stop and disable the legacy Zapret service before installing Zapret2.': _('Перед установкой остановите старый Zapret и отключите его автозапуск.'),
    'Fresh installation requires OpenWrt with firewall4.': _('Для первичной установки нужен OpenWrt с firewall4.'),
    'Fresh installation requires OpenWrt with firewall4 and no existing Zapret2 files.': _('Для первичной установки нужен OpenWrt с firewall4 без существующих файлов Zapret2.'),
    'No compatible Zapret2 binaries could be installed.': _('В релизе не найден совместимый комплект бинарников Zapret2.'),
    'OpenWrt could not install the kernel dependencies. See the installation log.': _('Не удалось установить зависимости ядра. Подробности в журнале.'),
    'Installation failed and could not be completely rolled back. See the installation log.': _('Установка завершилась ошибкой, откат выполнен частично. Подробности в журнале.'),
    'The stock profile did not pass nfqws2 validation.': _('nfqws2 отклонил стандартный профиль.'),
    'Zapret2 did not hold NFQUEUE and install firewall rules. The fresh installation was rolled back.': _('Служба не удержала NFQUEUE или не добавила правила. Выполнен откат установки.')
};

function releaseMessage(message) {
    if (!message) return '';
    if (backendMessages[message]) return backendMessages[message];
    const ready = message.match(/^(v[\d.]+) downloaded and verified\.$/);
    if (ready) return _('Архив %s скачан, SHA-256 совпал.').format(ready[1]);
    const download = message.match(/^Downloading (v[\d.]+)…$/);
    if (download) return _('Скачиваю архив %s…').format(download[1]);
    const latest = message.match(/^Latest stable release: (v[\d.]+)\.$/);
    if (latest) return _('Последний стабильный релиз — %s.').format(latest[1]);
    const installed = message.match(/^(v[\d.]+) installed \((linux-[\w-]+)\)\. Zapret2 is running and enabled at boot\.$/);
    if (installed) return _('Zapret2 %s установлен (%s), запущен и добавлен в автозапуск.').format(installed[1], installed[2]);
    return message;
}

function heading(title, description) {
    return E('div', { class: 'z2-section-head' }, [
        E('h2', {}, [title]), E('p', {}, [description])
    ]);
}

function empty(text) {
    return E('p', { class: 'z2-empty' }, [text]);
}

return view.extend({
    load() {
        return getStatus().catch(() => null);
    },

    render(data) {
        this.writable = L.hasViewPermission();
        this.data = null;
        this.fields = {};
        this.buttons = {};
        this.tabs = {};
        this.panels = {};
        this.pending = null;
        this.detailsKey = undefined;
        this.details = null;
        this.detailsError = false;
        this.currentTab = 'overview';
        this.releaseChecked = false;
        this.editor = strategyEditor;

        const f = (name, cls, tag = 'span') => {
            this.fields[name] = E(tag, { class: cls || '' });
            return this.fields[name];
        };
        const button = (name, style = 'secondary') => {
            this.buttons[name] = E('button', {
                type: 'button', class: 'z2-button z2-' + style,
                click: () => this.confirmAction(name)
            }, [commandNames[name]]);
            return this.buttons[name];
        };
        const linkButton = (text, tab) => E('button', {
            type: 'button', class: 'z2-textbutton', click: () => this.openTab(tab)
        }, [text]);
        const card = (label, node, footer) => E('article', { class: 'z2-card z2-stat' }, [
            E('span', { class: 'z2-caption' }, [label]), node, footer || ''
        ]);

        const labels = {
            overview: _('Обзор'), profile: _('Активный профиль'), strategies: _('Стратегии'),
            lists: _('Списки'), updates: _('Обновления')
        };
        for (const [id, label] of Object.entries(labels)) {
            this.tabs[id] = E('button', {
                type: 'button', class: 'z2-tab', 'aria-controls': 'z2-panel-' + id,
                click: () => this.openTab(id)
            }, [label]);
            this.panels[id] = E('section', { id: 'z2-panel-' + id, class: 'z2-panel' });
        }

        this.installCard = E('article', { class: 'z2-card z2-install-card', hidden: true }, [
            heading(_('Первичная установка'), _('LuCI скачает официальный релиз, подберёт бинарники и запустит службу со стандартным профилем.')),
            E('div', { class: 'z2-actions' }, [button('install', 'primary')]),
            f('installResult', 'z2-release-result', 'p'),
            E('details', { class: 'z2-editor-log', hidden: true }, [
                E('summary', {}, [_('Журнал установки')]), f('installLog', 'z2-entries', 'pre')
            ])
        ]);
        this.fields.installResult.setAttribute('role', 'status');
        this.panels.overview.append(
            this.installCard,
            E('div', { class: 'z2-stats' }, [
                card(_('Автозапуск'), f('boot', 'z2-value'), _('При загрузке роутера')),
                card(_('YouTube WS'), f('ws', 'z2-value'), linkButton(_('Посмотреть профиль'), 'profile')),
                card(_('Версия nfqws2'), f('version', 'z2-value'), linkButton(_('Открыть обновления'), 'updates'))
            ]),
            E('div', { class: 'z2-grid' }, [
                E('article', { class: 'z2-card' }, [
                    heading(_('Управление службой'), _('Команды выполняются сразу.')),
                    E('div', { class: 'z2-actions' }, [
                        button('start', 'primary'), button('restart', 'primary'), button('stop', 'danger')
                    ]),
                    E('div', { class: 'z2-separator' }),
                    E('div', { class: 'z2-actions' }, [button('enable'), button('disable')])
                ]),
                E('article', { class: 'z2-card' }, [
                    heading(_('Активная конфигурация'), _('Профиль, с которым запущен Zapret2.')),
                    f('activeFile', 'z2-path', 'code'),
                    E('div', { class: 'z2-actions' }, [
                        linkButton(_('Правила профиля'), 'profile'),
                        linkButton(_('Домены и IP'), 'lists')
                    ])
                ])
            ])
        );

        this.panels.profile.append(
            E('article', { class: 'z2-card' }, [
                heading(_('Правила обработки'), _('Порядок профилей и их фильтры TCP и UDP.')),
                f('profileFile', 'z2-path', 'code'),
                f('rules', 'z2-rule-list', 'div')
            ])
        );

        const search = E('input', {
            type: 'search', class: 'z2-input', placeholder: _('Домен или IP'),
            'aria-label': _('Поиск по выбранному списку'),
            input: () => this.renderSelectedList()
        });
        this.listSearch = search;
        this.panels.strategies.append(this.editor.create(this));

        this.panels.lists.append(
            E('article', { class: 'z2-card' }, [
                heading(_('Игровой фильтр'), _('Готовые исключения для античитов, обновлений и игровых платформ.')),
                f('gameFilters', 'z2-game-actions', 'div')
            ]),
            E('article', { class: 'z2-card' }, [
                heading(_('Домены и IP'), _('Файлы из активного профиля. Выберите список для просмотра и поиска.')),
                E('div', { class: 'z2-list-layout' }, [
                    f('listNav', 'z2-list-nav', 'div'),
                    E('div', { class: 'z2-list-body' }, [
                        f('selectedList', 'z2-selected', 'h3'), f('listPath', 'z2-path', 'code'),
                        f('listKind', 'z2-caption', 'p'),
                        E('button', { type: 'button', class: 'z2-button', hidden: true,
                            click: () => { if (this.editableList) this.editor.editList(this.editableList); }
                        }, [_('Редактировать список')]),
                        search, f('listSummary', 'z2-caption', 'p'), f('listContents', 'z2-entries', 'pre')
                    ])
                ])
            ])
        );

        this.panels.updates.append(
            E('article', { class: 'z2-card' }, [
                heading(_('Обновление Zapret2'), _('Архив скачивается на роутер. Установка запускается отдельной командой.')),
                E('div', { class: 'z2-version-grid' }, [
                    E('div', { class: 'z2-version-card' }, [
                        E('h3', {}, [_('На роутере')]), f('installed', 'z2-value', 'code')
                    ]),
                    E('div', { class: 'z2-version-card' }, [
                        E('h3', {}, [_('Последний релиз GitHub')]), f('latest', 'z2-value', 'code'), button('check_release')
                    ])
                ]),
                E('div', { class: 'z2-release-strip' }, [
                    button('download', 'primary'), button('apply_update', 'primary'),
                    E('span', {}, [_('Скачанный архив: '), f('downloaded', 'z2-caption')])
                ]),
                f('releaseResult', 'z2-release-result', 'p')
            ])
        );

        const page = E('div', { class: 'z2-dashboard' }, [
            E('link', { rel: 'stylesheet', href: L.resource('zapret2/overview.css') + '?v=10' }),
            E('div', { class: 'z2-hero' }, [
                E('div', {}, [E('h2', {}, ['Zapret2']), f('heroProfile', 'z2-hero-profile', 'p')]),
                f('heroState', 'z2-pip', 'span')
            ]),
            E('nav', { class: 'z2-tabs', 'aria-label': _('Разделы Zapret2') }, Object.values(this.tabs)),
            f('notice', 'z2-notice', 'p'),
            ...Object.values(this.panels)
        ]);
        this.fields.notice.setAttribute('role', 'status');
        this.fields.releaseResult.setAttribute('role', 'status');
        this.editListButton = this.fields.listKind.nextElementSibling;
        this.openTab('overview');
        this.showStatus(data);
        poll.add(() => this.refreshStatus(), 3);
        return page;
    },

    openTab(id) {
        this.currentTab = id;
        for (const name of Object.keys(this.panels)) {
            this.panels[name].hidden = id !== name;
            if (id === name) this.tabs[name].setAttribute('aria-current', 'page');
            else this.tabs[name].removeAttribute('aria-current');
        }
        if (id === 'profile' || id === 'lists') this.loadDetails();
        if (id === 'strategies') this.editor.refresh();
        if (id === 'updates' && !this.releaseChecked && this.writable && this.data && !this.data.busy) {
            this.releaseChecked = true;
            this.run('check_release');
        }
    },

    showStatus(data) {
        const f = this.fields;
        this.data = data;
        const installed = data?.installed;
        const running = data?.running;
        const profile = data?.profile || '';
        const version = (data?.version || '').match(/\bv\d+\.\d+\.\d+\b/)?.[0] || '—';
        f.heroState.textContent = !data ? _('Нет связи') : !installed ? _('Не установлена') :
            running ? _('Работает') : _('Остановлена');
        f.heroState.dataset.state = running ? 'on' : 'off';
        f.heroProfile.textContent = profile ? profile.split('/').pop() : _('Управление службой OpenWrt');
        f.boot.textContent = !data ? '—' : data.enabled ? _('Включён') : _('Выключен');
        f.ws.textContent = data?.ws == null ? '—' : data.ws ? _('Включён') : _('Выключен');
        f.version.textContent = version;
        f.installed.textContent = version;
        f.version.title = data?.version || '';
        f.activeFile.textContent = profile || _('Определяется конфигурацией');
        f.profileFile.textContent = profile || _('Отдельный файл не определён');
        f.latest.textContent = data?.latest || '—';
        f.downloaded.textContent = data?.downloaded || '—';
        const same = data?.latest && data.latest === version;
        const comparison = same ? _('Установлена последняя версия.') :
            data?.latest && version !== '—' ? _('Версии отличаются.') : _('Проверьте версию в репозитории.');
        const currentArchive = data?.downloaded && data.downloaded === version;
        f.releaseResult.textContent = data?.busy ? releaseMessage(data.result) || _('Операция выполняется…') :
            [comparison, releaseMessage(data?.result), currentArchive && !same ? _('Скачанная версия уже установлена.') : ''].filter(Boolean).join(' ');
        if (!data) this.notify(_('Не удалось получить состояние Zapret2.'), 'error');
        else if (this.noticeOffline) this.notify('', '');
        this.noticeOffline = !data;
        this.installCard.hidden = !data || (installed && !data.install_phase);
        f.installResult.textContent = releaseMessage(data?.install_result) ||
            (data?.install_phase === 'busy' ? _('Установка выполняется…') :
                data && !installed && !data.installable ?
                    _('Первичная установка доступна на OpenWrt с firewall4 без существующих файлов Zapret2.') : '');
        f.installResult.dataset.type = data?.install_phase || '';
        f.installLog.textContent = data?.install_log || '';
        f.installLog.parentElement.hidden = !data?.install_log;
        this.updateButtons();
        this.editor.tick(data);
        if (data && (this.currentTab === 'profile' || this.currentTab === 'lists')) this.loadDetails();
    },

    updateButtons() {
        const data = this.data;
        const current = this.fields.installed.textContent;
        const locked = !data || !this.writable || !!this.pending || !!data.busy;
        const releaseDifferent = !!data?.latest && current !== '—' && data.latest !== current;
        const parse = v => /^v\d+\.\d+\.\d+$/.test(v || '') ? v.slice(1).split('.').map(Number) : [];
        const base = parse(current);
        const remote = parse(data?.latest);
        const firstDifference = remote.findIndex((value, i) => value !== base[i]);
        const upgrade = base.length === 3 && remote.length === 3 && firstDifference >= 0 &&
            remote[firstDifference] > base[firstDifference];
        const available = {
            start: data?.installed && !data.running, stop: data?.running, restart: data?.running,
            enable: data?.installed && !data.enabled, disable: data?.enabled,
            check_release: true, download: releaseDifferent, install: data?.installable,
            apply_update: data?.running && upgrade && data.downloaded === data.latest
        };
        for (const [name, button] of Object.entries(this.buttons)) {
            button.disabled = locked || !available[name];
            if (name === 'install') {
                button.hidden = !data?.installable || (data.install_phase === 'busy' && !!data.busy);
                continue;
            }
            button.hidden = name === 'download' ? !releaseDifferent : name === 'apply_update' ? !upgrade || data?.downloaded !== data?.latest : name === 'enable' ? !!data?.enabled : name === 'disable' ? !data?.enabled : name === 'start' ? !!data?.running : name === 'restart' || name === 'stop' ? !data?.running : false;
        }
    },

    refreshStatus() {
        return getStatus().then(data => this.showStatus(data)).catch(() => this.showStatus(null));
    },

    notify(message, type) {
        this.fields.notice.textContent = message;
        this.fields.notice.dataset.type = type;
        this.fields.notice.hidden = !message;
    },

    confirmAction(name) {
        const messages = {
            install: _('Будет скачан официальный релиз и при необходимости установлены системные зависимости из репозиториев OpenWrt. Zapret2 запустится со стандартным профилем и будет включён в автозапуск.'),
            stop: _('Обработка трафика приостановится до следующего запуска службы.'),
            apply_update: _('Для установки служба кратковременно перезапустится. Если запуск завершится ошибкой, будет восстановлен предыдущий бинарный файл.')
        };
        if (!messages[name]) return this.run(name);
        ui.showModal(commandNames[name], [
            E('p', {}, [messages[name]]),
            E('div', { class: 'right' }, [
                E('button', { type: 'button', class: 'btn', click: () => ui.hideModal() }, [_('Отмена')]),
                ' ',
                E('button', { type: 'button', class: 'btn cbi-button cbi-button-action',
                    click: () => { ui.hideModal(); return this.run(name); }
                }, [commandNames[name]])
            ])
        ]);
        return undefined;
    },

    run(name) {
        if (this.pending || this.buttons[name].disabled) return Promise.resolve();
        this.pending = name;
        this.notify(_('Выполняю команду…'), '');
        this.updateButtons();
        return commands[name]().then(result => {
            this.notify(releaseMessage(result.message) || _('Команда завершена.'), result.ok ? 'ok' : 'error');
        }).catch(() => {
            this.notify(_('Команда не выполнена. Проверьте соединение и права доступа.'), 'error');
        }).then(() => this.refreshStatus()).finally(() => {
            this.pending = null;
            this.updateButtons();
        });
    },

    loadDetails(force) {
        if (!this.data) return;
        const key = this.data.profile || '';
        if (!force && this.detailsKey === key) return;
        this.detailsKey = key;
        this.details = null;
        this.detailsError = false;
        this.renderDetails();
        return inspect().then(data => {
            if (this.detailsKey !== key) return;
            this.details = data;
            this.renderDetails();
        }).catch(() => {
            if (this.detailsKey !== key) return;
            this.detailsError = true;
            this.renderDetails();
        });
    },

    renderDetails() {
        const f = this.fields;
        const data = this.details;
        if (!data) {
            const message = this.detailsError ? _('Не удалось прочитать профиль.') : _('Загрузка…');
            f.rules.replaceChildren(empty(message));
            f.gameFilters.replaceChildren(empty(message));
            f.listNav.replaceChildren(empty(message));
            if (this.detailsError) {
                f.rules.append(E('button', { type: 'button', class: 'z2-textbutton',
                    click: () => this.loadDetails(true) }, [_('Повторить')]));
                f.listNav.append(E('button', { type: 'button', class: 'z2-textbutton',
                    click: () => this.loadDetails(true) }, [_('Повторить')]));
            }
            this.renderSelectedList();
            return;
        }
        const rules = data.rules || [];
        f.rules.replaceChildren(...(rules.length ? rules.map((rule, index) =>
            E('article', { class: 'z2-rule' }, [
                E('span', { class: 'z2-rule-index' }, [String(index + 1)]),
                E('strong', {}, [rule.name]),
                E('div', { class: 'z2-tags' }, [
                    rule.tcp ? E('code', {}, ['TCP ', rule.tcp]) : '',
                    rule.udp ? E('code', {}, ['UDP ', rule.udp]) : '',
                    rule.domains ? E('code', {}, [rule.domains]) : ''
                ])
            ])
        ) : [empty(_('Нет доступных правил в отдельном файле профиля.'))]));
        const lists = data.lists || [];
        const targets = lists.filter(l => l.kind === 'hostlist-exclude' && !l.compressed &&
            /^(list-.+-user[.]txt|zapret-hosts-user.*[.]txt)$/.test(l.name));
        f.gameFilters.replaceChildren(...targets.map(list => {
            const b = E('button', { type: 'button', class: 'z2-button z2-primary',
                click: () => this.editor.gameFilter(list) }, [_('Настроить · ') + list.name]);
            b.disabled = !this.writable || !!this.data?.busy;
            return b;
        }));
        if (!targets.length) f.gameFilters.append(empty(_('В профиле нет пользовательского списка --hostlist-exclude. Подключите его в нужных правилах стратегии.')));
        if (!lists.some(list => list.path === this.selectedPath)) this.selectedPath = lists[0]?.path;
        f.listNav.replaceChildren(...(lists.length ? lists.map(list =>
            E('button', {
                type: 'button', class: 'z2-list-choice',
                'aria-pressed': String(this.selectedPath === list.path),
                click: () => {
                    this.selectedPath = list.path;
                    this.listSearch.value = '';
                    this.renderDetails();
                }
            }, [E('strong', {}, [list.name]), E('span', { class: 'z2-list-meta' }, [
                list.kind.startsWith('ipset') ? 'IP' : _('Домены'),
                list.kind.endsWith('exclude') ? ' · ' + _('исключения') : '',
                ' · ',
                list.compressed ? _('архив') : list.entries ? _('записей: %s').format(list.count) : _('только сведения')
            ])])
        ) : [empty(_('В профиле нет внешних списков.'))]));
        this.renderSelectedList();
    },

    renderSelectedList() {
        const f = this.fields;
        const list = (this.details?.lists || []).find(item => item.path === this.selectedPath);
        this.listSearch.disabled = !list?.entries;
        f.selectedList.textContent = list?.name || '';
        f.listPath.textContent = list?.path || '';
        this.editableList = list?.entries && /^(list-.+-user\.txt|ipset-.+-user\.txt|zapret-(hosts|ip)-user.*\.txt)$/.test(list.name) ? list : null;
        this.editListButton.hidden = !this.editableList || !this.writable;
        this.editListButton.disabled = !!this.data?.busy;
        f.listKind.textContent = list ? (this.editableList ? _('Пользовательский список') : _('Просмотр')) : '';
        const query = this.listSearch.value.trim().toLowerCase();
        const matches = list?.entries?.filter(line => line.toLowerCase().includes(query)) || [];
        f.listSummary.textContent = !list ? '' : list.entries ?
            _('Показано %s из %s').format(matches.length, list.count) :
            list.compressed ? _('Сжатый список. Содержимое не загружается в панель.') :
            _('Список не читается или превышает предел просмотра.');
        f.listContents.hidden = !list?.entries;
        f.listContents.textContent = matches.join('\n') || _('Совпадений нет.');
    },

    handleSaveApply: null,
    handleSave: null,
    handleReset: null
});
