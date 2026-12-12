-- 재청소 요청 이력. 요청마다 한 줄을 추가만 한다(증빙 사진과 같은 방식).
-- 다시 할 항목(item_ids)을 함께 남겨, 매니저가 몇 번 반려했고 어느 항목이었는지를 볼 수 있게 한다.
create table redo_requests (
    seq          bigserial primary key,
    task_id      text not null references cleaning_tasks (id) on delete cascade,
    reason       text not null,
    note         text,
    item_ids     jsonb not null default '[]', -- 비어 있으면 전체 항목 (항목을 고르기 전 데이터)
    requested_at timestamptz not null
);
create index redo_requests_task_idx on redo_requests (task_id, seq);

-- 마지막 요청만 담던 열을 이력으로 옮기고 지운다
insert into redo_requests (task_id, reason, note, requested_at)
select id, redo_reason, redo_note, redo_requested_at from cleaning_tasks where redo_requested_at is not null;

alter table cleaning_tasks drop column redo_reason, drop column redo_note, drop column redo_requested_at;
