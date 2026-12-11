'use strict';
'require baseclass';

// Reference metadata for the public --lua-desync callbacks documented in v1.0.8.
// This is help text only. Selecting a callback does not load or execute Lua.
const manual = 'https://github.com/bol-van/zapret2/blob/v1.0.8/docs/manual.en.md#';
const parameter = (name, hint, type = 'value') => ({ name, hint, type });
const v = parameter;
const flag = (name, hint) => parameter(name, hint, 'flag');
const both = (name, hint) => parameter(name, hint, 'both');
const group = (title, params) => ({ title, params });
const entry = (category, hint, params = [], groups = []) => ({ category, hint, params, groups });

const categories = {
    base: _('Общие и диагностика'),
    http: _('HTTP'),
    tcp: _('TCP'),
    udp: _('UDP'),
    packet: _('Пакеты и полезная нагрузка'),
    orchestration: _('Управление очередью действий')
};

const standard = {
    direction: group(_('Направление'), [
        v('dir', _('Допустимые значения: in, out, any.'))
    ]),
    payload: group(_('Тип полезной нагрузки'), [
        v('payload', _('Типы данных через запятую. Префикс ~ инвертирует условие.'))
    ]),
    header: group(_('Заголовки IP и TCP'), [
        v('ip_ttl', _('Время жизни пакета IPv4.')),
        v('ip6_ttl', _('Максимальное число переходов для IPv6.')),
        v('ip_autottl', _('Автоматический расчёт TTL IPv4. Формат delta,min-max.')),
        v('ip6_autottl', _('Автоматический расчёт Hop Limit IPv6. Формат delta,min-max.')),
        both('ip6_hopbyhop', _('Заголовок IPv6 Hop-by-Hop. Можно указать содержимое в HEX.')),
        both('ip6_hopbyhop2', _('Второй заголовок IPv6 Hop-by-Hop. Можно указать содержимое в HEX.')),
        both('ip6_destopt', _('Заголовок IPv6 Destination Options; можно указать содержимое в HEX.')),
        both('ip6_destopt2', _('Второй заголовок IPv6 Destination Options; можно указать содержимое в HEX.')),
        both('ip6_routing', _('Заголовок маршрутизации IPv6; можно указать содержимое в HEX.')),
        both('ip6_ah', _('Заголовок аутентификации IPv6; можно указать содержимое в HEX.')),
        v('tcp_seq', _('Смещение TCP Sequence Number.')),
        v('tcp_ack', _('Смещение TCP Acknowledgment Number.')),
        v('tcp_ts', _('Смещение существующей TCP-метки времени.')),
        both('tcp_md5', _('Опция TCP MD5. Можно указать 16 байт в HEX.')),
        v('tcp_flags_set', _('Установить указанные флаги TCP, перечисленные через запятую.')),
        v('tcp_flags_unset', _('Снять указанные флаги TCP, перечисленные через запятую.')),
        flag('tcp_ts_up', _('Перенести существующую опцию TCP Timestamp в начало.')),
        flag('tcp_nop_del', _('Удалить опции TCP NOP.')),
        v('fool', _('Имя пользовательской Lua-функции обработки заголовков.'))
    ]),
    ipid: group(_('Идентификатор IPv4'), [
        v('ip_id', _('Режим: seq, rnd, zero или none.')),
        flag('ip_id_conn', _('Сохранять последовательность IP ID в рамках соединения.'))
    ]),
    frag: group(_('Фрагментация IP'), [
        both('ipfrag', _('Включить фрагментацию. Без значения используется ipfrag2.')),
        flag('ipfrag_disorder', _('Отправлять фрагменты в обратном порядке.')),
        v('ipfrag_pos_udp', _('Позиция фрагментации UDP для ipfrag2, кратная 8.')),
        v('ipfrag_pos_tcp', _('Позиция фрагментации TCP для ipfrag2, кратная 8.')),
        v('ipfrag_next', _('Номер следующего протокола во втором фрагменте IPv6.'))
    ]),
    reconstruct: group(_('Сборка пакета'), [
        flag('keepsum', _('Оставить исходную контрольную сумму.')),
        flag('badsum', _('Изменить контрольную сумму транспортного уровня.')),
        flag('ip6_preserve_next', _('Сохранить номера следующих протоколов из заголовков IPv6.')),
        v('ip6_last_proto', _('Номер протокола после последнего расширенного заголовка IPv6.'))
    ]),
    send: group(_('Отправка'), [
        v('repeats', _('Сколько раз отправить каждый сформированный пакет.')),
        v('fwmark', _('Метка отправляемого пакета на Linux.')),
        v('ifout', _('Имя выходного интерфейса.'))
    ]),
    check: group(_('Проверка соединения'), [
        v('key', _('Ключ группы состояния для хранения результатов.')),
        v('hostkey', _('Имя функции, вычисляющей ключ хоста.')),
        flag('reqhost', _('Требовать известное имя хоста.')),
        v('nld', _('Уровень домена, до которого сокращается имя.')),
        v('success_detector', _('Имя обработчика успешного соединения.')),
        v('failure_detector', _('Имя обработчика неудачного соединения.')),
        v('fails', _('Сколько неудач нужно до перехода к следующему варианту.')),
        v('maxtime', _('Интервал в секундах до сброса счётчика неудач.')),
        v('maxseq', _('Граница исходящих данных для проверки соединения.')),
        v('inseq', _('Граница входящих данных для проверки соединения.')),
        v('udp_out', _('Порог исходящих UDP-пакетов.')),
        v('udp_in', _('Порог входящих UDP-пакетов.')),
        v('retrans', _('Порог повторных передач TCP.')),
        flag('reset', _('Завершить ожидание при обнаружении неудачи.')),
        flag('no_rst', _('Не считать TCP RST признаком неудачи.')),
        flag('no_http_redirect', _('Не считать HTTP-переадресацию признаком неудачи.'))
    ])
};

const dir = ['direction'];
const packet = ['direction', 'payload'];
const transmit = ['frag', 'reconstruct', 'send'];
const mutable = ['header', 'ipid'];
const commonSend = [...packet, ...mutable, ...transmit];
const fakeSplitSend = [...packet, ...mutable, 'reconstruct', 'send'];

const blob = v('blob', _('Имя бинарных данных, объявленных через --blob или в Lua.'));
const pos = v('pos', _('Позиции сегментации: маркеры или смещения в формате функции.'));
const overlap = v('seqovl', _('Перекрытие сегмента TCP; формат зависит от выбранной функции.'));
const overlapPattern = v('seqovl_pattern', _('Имя бинарных данных для заполнения перекрытия.'));
const pattern = v('pattern', _('Имя бинарного шаблона заполнения.'));
const optional = flag('optional', _('Разрешить продолжить работу профиля, если указанные бинарные данные отсутствуют.'));
const nodrop = flag('nodrop', _('Сохранить исходный пакет при выполнении действия.'));
const tls = v('tls_mod', _('Список преобразований TLS, поддерживаемых функцией tls_mod.'));
const split = [pos, overlap, overlapPattern, blob, optional, nodrop];
const nofakes = [1, 2, 3, 4].map(number =>
    flag('nofake' + number, _('Пропустить дополнительный сегмент №%s.').format(number)));
const iff = v('iff', _('Имя Lua-функции условия.'));
const neg = flag('neg', _('Инвертировать результат условия.'));
const instances = v('instances', _('Количество следующих действий, к которым относится команда.'));

const functions = {
    pass: entry('base', _('Оставляет пакет без изменений.')),
    pktdebug: entry('base', _('Пишет структуру пакета в журнал отладки.')),
    argdebug: entry('base', _('Пишет аргументы действия в журнал отладки.')),
    posdebug: entry('base', _('Пишет позиции входящего и исходящего потока в журнал.')),
    luaexec: entry('base', _('Исполняет переданный фрагмент Lua.'), [v('code', _('Фрагмент Lua. Для длинного кода удобнее отдельный файл.'))]),
    detect_payload_str: entry('base', _('Присваивает тип нагрузки, если найдена указанная строка.'), [
        v('pattern', _('Подстрока для поиска.')), v('payload', _('Тип при совпадении.')),
        v('undetected', _('Тип при отсутствии совпадения.'))
    ]),
    desync_orchestrator_example: entry('base', _('Пример оркестратора. Выполняет исходный план действий.')),
    drop: entry('packet', _('Отбрасывает подходящий пакет.'), [], packet),
    send: entry('packet', _('Отправляет копию пакета.'), [
        v('delay', _('Задержка отправки в миллисекундах.'))
    ], [...dir, ...mutable, ...transmit]),
    pktmod: entry('packet', _('Изменяет поля заголовков пакета.'), [], [...dir, ...mutable]),
    fake: entry('packet', _('Отправляет дополнительные пакеты с выбранными бинарными данными.'), [blob, optional, tls], commonSend),
    tls_client_hello_clone: entry('packet', _('Сохраняет копию TLS ClientHello в именованные бинарные данные.'), [
        v('blob', _('Имя результата, куда будет сохранена копия.')),
        v('fallback', _('Имя резервных данных, если ClientHello не распознан.')),
        flag('sni_del_ext', _('Удалить расширение SNI целиком.')),
        flag('sni_del', _('Удалить имена из SNI.')),
        v('sni_snt', _('Тип имени для существующих записей SNI.')),
        v('sni_snt_new', _('Тип имени для добавляемых записей SNI.')),
        v('sni_first', _('Имя, которое добавляется в начало SNI.')),
        v('sni_last', _('Имя, которое добавляется в конец SNI.'))
    ], dir),
    http_hostcase: entry('http', _('Меняет написание имени заголовка Host.'), [
        v('spell', _('Точное написание имени заголовка с учётом регистра.'))
    ], dir),
    http_domcase: entry('http', _('Меняет регистр символов в имени хоста HTTP.'), [], dir),
    http_methodeol: entry('http', _('Добавляет перевод строки перед методом HTTP.'), [], dir),
    http_unixeol: entry('http', _('Меняет окончания строк в HTTP-заголовках на LF.'), [], dir),
    wsize: entry('tcp', _('Задаёт размер TCP-окна в ответе SYN/ACK.'), [
        v('wsize', _('Значение поля TCP Window Size.')),
        v('scale', _('Коэффициент Window Scale, если опция присутствует.'))
    ]),
    wssize: entry('tcp', _('Изменяет окно TCP в пределах действия профиля.'), [
        v('wsize', _('Значение поля TCP Window Size.')),
        v('scale', _('Коэффициент Window Scale, если опция присутствует.')),
        v('forced_cutoff', _('Типы нагрузки, после которых действие прекращается.'))
    ], dir),
    syndata: entry('tcp', _('Добавляет бинарные данные к подходящему TCP SYN.'), [blob, tls], ['header', ...transmit]),
    rst: entry('tcp', _('Формирует TCP RST.'), [flag('rstack', _('Установить также флаг ACK.'))], commonSend),
    multisplit: entry('tcp', _('Делит нагрузку TCP по указанным позициям.'), split, commonSend),
    multidisorder: entry('tcp', _('Делит нагрузку TCP и меняет порядок отправки частей.'), split, commonSend),
    multidisorder_legacy: entry('tcp', _('Вариант multidisorder с прежним порядком обработки.'), [
        pos, overlap, optional, overlapPattern
    ], commonSend),
    fakedsplit: entry('tcp', _('Разделяет TCP-данные и добавляет вспомогательные сегменты.'), [
        ...split, ...nofakes, pattern
    ], fakeSplitSend),
    fakeddisorder: entry('tcp', _('Вариант fakedsplit с другим порядком отправки сегментов.'), [
        ...split, ...nofakes, pattern
    ], fakeSplitSend),
    hostfakesplit: entry('tcp', _('Разделяет TCP-данные около имени хоста.'), [
        v('host', _('Шаблон имени хоста для дополнительных сегментов.')),
        v('midhost', _('Маркер дополнительного разбиения в части с исходным именем.')),
        v('disorder_after', _('Маркер разбиения заключительной части.')),
        ...nofakes.slice(0, 2), blob, optional, nodrop
    ], fakeSplitSend),
    tcpseg: entry('tcp', _('Выбирает часть нагрузки TCP по двум граничным маркерам.'), [
        pos, overlap, overlapPattern, blob, optional
    ], commonSend),
    oob: entry('tcp', _('Формирует срочный байт TCP.'), [
        v('char', _('Символ, передаваемый как срочное значение.')),
        v('byte', _('Числовое значение байта от 0 до 255.')),
        v('urp', _('Маркер указателя срочных данных: b или e.'))
    ], [...mutable, ...transmit]),
    synack: entry('tcp', _('Обрабатывает TCP SYN/ACK.'), [], transmit),
    synack_split: entry('tcp', _('Разделяет обработку TCP-рукопожатия по режиму.'), [
        v('mode', _('Один из режимов: syn, synack, acksyn.'))
    ], transmit),
    udplen: entry('udp', _('Изменяет длину полезной нагрузки UDP.'), [
        v('min', _('Минимальная исходная длина для обработки.')),
        v('max', _('Максимальная исходная длина для обработки.')),
        v('increment', _('Изменение длины в байтах со знаком.')),
        pattern, v('pattern_offset', _('Начальное смещение в шаблоне заполнения.'))
    ], packet),
    dht_dn: entry('udp', _('Изменяет префикс DHT-сообщения.'), [
        v('dn', _('Число после d в представлении DHT-сообщения.'))
    ], dir),
    circular: entry('orchestration', _('Перебирает варианты действий с учётом результата соединения.'), [], ['check']),
    repeater: entry('orchestration', _('Повторяет группу следующих действий.'), [
        instances, v('repeats', _('Количество повторов группы.')),
        flag('stop', _('Пропустить отдельное выполнение уже повторённых действий.')),
        flag('clear', _('Очистить оставшийся план после повторов.')), iff, neg
    ]),
    condition: entry('orchestration', _('Выполняет следующие действия, если условие выполнено.'), [iff, neg, instances]),
    per_instance_condition: entry('orchestration', _('Проверяет условие для отдельных следующих действий.'), [instances]),
    stopif: entry('orchestration', _('Останавливает выполнение по заданному условию.'), [iff, neg])
};

function groupsFor(name) {
    if (!Object.hasOwn(functions, name)) return [];
    const item = functions[name];
    const groups = item.params.length ? [group(_('Параметры функции'), item.params)] : [];
    return groups.concat(item.groups.map(key => standard[key]));
}

return baseclass.extend({ manual, categories, functions, groupsFor });
