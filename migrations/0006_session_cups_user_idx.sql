-- 記錄列表、統計與輸入建議都用 user_id 查杯，原本沒有索引，每次都掃過所有人的杯。
create index cupping_session_cups_user_position_idx on cupping_session_cups(user_id, position);
