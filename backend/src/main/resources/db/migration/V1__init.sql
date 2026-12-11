-- 지점, 객실, 작업자, 점검표, 예약, 청소 작업, 증빙 사진.
-- 판정 결과(Finding)는 저장하지 않는다. 시간이 흐르면 바뀌므로 읽을 때마다 규칙으로 계산한다.

create table rooms (
    id        text primary key,
    branch_id text not null,
    name      text not null,
    type      text not null
);
create index rooms_branch_idx on rooms (branch_id);

create table workers (
    id        text primary key,
    branch_id text not null,
    name      text not null
);

-- 사진: 시드 사진은 프런트엔드 정적 파일 주소(url), 청소자가 올린 사진은 바이트(content)
create table photos (
    id           text primary key,
    url          text,
    content_type text,
    content      bytea,
    created_at   timestamptz not null default now(),
    check ((url is null) <> (content is null))
);

create table checklist_templates (
    id        text primary key,
    version   int  not null,
    room_type text not null unique,
    items     jsonb not null -- [{id, labelKey, referencePhotoId}]
);

create table reservations (
    id               text primary key,
    room_id          text not null references rooms (id),
    check_in         timestamptz not null,
    check_out        timestamptz not null,
    actual_check_out timestamptz,
    guide_due_at     timestamptz not null,
    guide_sent_at    timestamptz
);
create index reservations_room_idx on reservations (room_id);

create table cleaning_tasks (
    id                    text primary key,
    room_id               text not null references rooms (id),
    worker_id             text not null references workers (id),
    status                text not null,
    scan_source           text,
    started_at            timestamptz,
    ended_at              timestamptz,
    -- 작업을 시작할 때 고정한 점검표. 한 번 쓰면 바꾸지 않고, 조회 조건으로도 쓰지 않아 jsonb 한 칸에 둔다
    checklist_template_id text,
    checklist_version     int,
    checklist_locked_at   timestamptz,
    checklist_items       jsonb,
    redo_reason           text,
    redo_note             text,
    redo_requested_at     timestamptz,
    approved_at           timestamptz,
    -- 낙관적 잠금: 청소자와 매니저가 같은 작업을 동시에 바꾸면 늦은 쪽이 409를 받는다
    version               bigint not null default 0
);
create index cleaning_tasks_room_idx on cleaning_tasks (room_id);

-- 증빙은 추가만 한다. 같은 항목을 다시 찍으면 새 행이 생기고 화면은 마지막 사진을 쓴다
create table evidence (
    seq          bigserial primary key,
    task_id      text not null references cleaning_tasks (id) on delete cascade,
    item_id      text not null,
    photo_id     text not null references photos (id),
    captured_at  timestamptz not null,
    captured_via text not null
);
create index evidence_task_idx on evidence (task_id, seq);

create table demo_meta (
    key   text primary key,
    value text not null
);
