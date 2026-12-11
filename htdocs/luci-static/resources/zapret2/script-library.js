'use strict';
'require baseclass';
'require rpc';
'require ui';
'require zapret2.strategy-model as model';

const method = (name, params = []) => rpc.declare({
    object: 'luci.zapret2.editor', method: name, params, reject: true, expect: { '': {} }
});
const listScripts = method('script_catalog');
const readScript = method('get_script', ['name']);
const checkScript = method('check_script', ['name', 'text']);
const saveScript = method('save_script', ['name', 'text', 'revision']);
const prefix = '@luci-file:';

function button(title, click, className = '', attributes = {}) {
    return E('button', { type: 'button', class: 'z2-button ' + className, click, ...attributes }, [title]);
}

return baseclass.extend({
    create(builder, owner) {
        this.builder = builder;
        this.owner = owner;
        this.revision = '';
        this.current = '';
        this.names = [];
        this.busy = false;
        this.changed = false;
        this.files = E('div', { class: 'z2-script-files' });
        this.order = E('div', { class: 'z2-script-order' });
        this.name = E('input', {
            type: 'text', class: 'z2-input', spellcheck: 'false', maxlength: 32,
            placeholder: 'my-helper', 'aria-label': _('Имя файла Lua'),
            input: () => { this.changed = true; this.updateButtons(); }
        });
        this.text = E('textarea', {
            class: 'z2-input z2-editor-text', rows: 15, spellcheck: 'false', 'aria-label': _('Внешний Lua-файл'),
            input: () => { this.changed = true; this.updateButtons(); }
        });
        this.status = E('pre', { class: 'z2-script-status', role: 'status', hidden: true });
        this.check = button(_('Проверить синтаксис'), () => this.submit(false));
        this.save = button(_('Сохранить файл'), () => this.submit(true), 'z2-primary');
        this.attach = button(_('Подключить к черновику'), () => this.attachFile(this.current));
        this.updateButtons();
        return E('section', { class: 'z2-script-library' }, [
            E('div', { class: 'z2-flow-lead' }, [
                E('div', {}, [
                    E('h3', {}, [_('Lua-файлы')]),
                    E('p', {}, [_('Сохраняйте скрипты в библиотеке и подключайте их к черновику в нужном порядке.')])
                ]),
                button(_('Новый файл'), () => this.confirmDiscard(() => this.blank()))
            ]),
            E('div', { class: 'z2-script-layout' }, [
                E('nav', { class: 'z2-flow-nav', 'aria-label': _('Файлы в библиотеке') }, [
                    E('span', { class: 'z2-caption' }, [_('Библиотека')]), this.files
                ]),
                E('div', { class: 'z2-script-editor' }, [
                    E('label', {}, [E('span', {}, [_('Имя файла')]), this.name]),
                    this.text,
                    E('div', { class: 'z2-actions' }, [this.check, this.save, this.attach]),
                    this.status
                ])
            ]),
            E('div', { class: 'z2-script-order-card' }, [
                E('h3', {}, [_('Порядок загрузки в черновике')]),
                E('p', {}, [_('Стандартные библиотеки OpenWrt загружаются раньше этих строк. Перестановка действует после сохранения и применения черновика.')]),
                this.order
            ])
        ]);
    },

    show() {
        this.renderOrder();
        return this.refresh();
    },

    refresh() {
        return listScripts().then(data => {
            this.names = data.scripts || [];
            this.renderFiles();
        }).catch(() => this.notify(_('Не удалось получить библиотеку Lua.'), 'error'));
    },

    notify(text, kind) {
        this.status.textContent = text || '';
        this.status.hidden = !text;
        this.status.dataset.kind = kind || '';
    },

    updateButtons() {
        const permitted = this.owner.writable && !this.busy;
        const named = /^[a-z0-9][a-z0-9_-]{0,31}$/.test(this.name.value);
        this.check.disabled = !permitted || !named;
        this.save.disabled = !permitted || !named;
        this.attach.disabled = !permitted || !this.current || this.changed || !!this.builder.doc?.blocked;
        this.name.readOnly = !!this.current;
    },

    confirmDiscard(next) {
        if (!this.changed) return next();
        ui.showModal(_('Несохранённые изменения'), [
            E('p', {}, [_('Открытие другого файла сбросит несохранённый текст.')]),
            E('div', { class: 'right' }, [
                button(_('Отмена'), () => ui.hideModal()), ' ',
                button(_('Продолжить'), () => { ui.hideModal(); return next(); }, 'z2-primary')
            ])
        ]);
        return undefined;
    },

    blank() {
        this.current = this.revision = this.name.value = this.text.value = '';
        this.changed = false;
        this.notify('');
        this.renderFiles();
        this.updateButtons();
        this.name.focus();
    },

    renderFiles() {
        this.files.replaceChildren(...(this.names.length ? this.names.map(name =>
            E('button', {
                type: 'button', class: 'z2-flow-nav-button', 'aria-current': this.current === name ? 'page' : null,
                click: () => this.confirmDiscard(() => this.open(name))
            }, [E('span', { class: 'z2-flow-nav-number', 'aria-hidden': 'true' }, ['L']),
                E('strong', {}, [name + '.lua'])])
        ) : [E('p', { class: 'z2-caption' }, [_('Пока нет сохранённых файлов.')])]));
    },

    open(name) {
        this.busy = true;
        this.updateButtons();
        return readScript(name).then(data => {
            if (!data.ok) throw new Error(data.message);
            this.current = this.name.value = data.name;
            this.text.value = data.text ?? '';
            this.revision = data.revision;
            this.changed = false;
            this.notify('');
            this.renderFiles();
        }).catch(error => this.notify(error.message, 'error')).finally(() => {
            this.busy = false;
            this.updateButtons();
        });
    },

    submit(persist) {
        if ((persist ? this.save : this.check).disabled) return Promise.resolve();
        const name = this.name.value;
        const text = this.text.value;
        this.busy = true;
        this.updateButtons();
        return (persist ? saveScript(name, text, this.revision) : checkScript(name, text, '')).then(data => {
            if (!data.ok) throw new Error(data.message);
            this.notify(data.message, 'ok');
            if (persist) {
                this.current = this.name.value = name;
                this.revision = data.revision;
                this.changed = this.text.value !== text;
                return this.refresh();
            }
            return undefined;
        }).catch(error => this.notify(error.message, 'error')).finally(() => {
            this.busy = false;
            this.updateButtons();
        });
    },

    attached() {
        if (!this.builder.doc || this.builder.doc.blocked) return [];
        return this.builder.doc.global.flatMap((line, index) => {
            const item = model.option(line);
            return item?.name === 'lua-init' ? [{ index, value: item.value || '' }] : [];
        });
    },

    attachFile(name) {
        const token = prefix + name;
        if (this.attached().some(item => item.value.trim() === token)) {
            this.notify(_('Файл уже подключён к черновику.'));
            return;
        }
        this.builder.doc.global.push('--lua-init=' + token);
        this.builder.commit(true);
        this.notify(_('Файл добавлен в черновик. Сохраните черновик стратегии.'), 'ok');
    },

    move(entries, index, by) {
        const source = entries[index].index;
        const other = entries[index + by]?.index;
        if (other == null) return;
        const lines = this.builder.doc.global;
        [lines[source], lines[other]] = [lines[other], lines[source]];
        this.builder.commit(true);
    },

    renderOrder() {
        if (this.builder.doc?.blocked) {
            this.order.replaceChildren(E('p', { class: 'z2-caption' }, [_('Порядок загрузки можно изменить в текстовом режиме этого черновика.')]));
            this.updateButtons();
            return;
        }
        const entries = this.attached();
        this.order.replaceChildren(...(entries.length ? entries.map((item, index) => {
            const managed = item.value.startsWith(prefix);
            const label = managed ? item.value.slice(prefix.length) + '.lua' :
                item.value === '@luci-script' ? _('Встроенный Lua черновика') : item.value || '—';
            return E('div', { class: 'z2-script-order-row' }, [
                E('span', { class: 'z2-flow-nav-number' }, [String(index + 1)]),
                E('div', {}, [E('code', {}, [label]),
                    E('small', { class: 'z2-caption' }, [managed ? _('Библиотека LuCI') : _('Аргумент nfqws2')])]),
                E('div', { class: 'z2-builder-reorder' }, [
                    button('↑', () => this.move(entries, index, -1), '', {
                        disabled: index === 0 || !this.owner.writable || null, 'aria-label': _('Загрузить раньше: ') + label
                    }),
                    button('↓', () => this.move(entries, index, 1), '', {
                        disabled: index === entries.length - 1 || !this.owner.writable || null, 'aria-label': _('Загрузить позже: ') + label
                    }),
                    button(_('Отключить'), () => {
                        this.builder.doc.global.splice(item.index, 1);
                        this.builder.commit(true);
                    }, '', { disabled: !this.owner.writable || null, 'aria-label': _('Отключить: ') + label })
                ])
            ]);
        }) : [E('p', { class: 'z2-caption' }, [_('Пока не подключены Lua-файлы.')])]));
        this.updateButtons();
    }
});
