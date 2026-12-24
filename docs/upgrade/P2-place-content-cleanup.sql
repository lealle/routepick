-- P2: DB에 저장한 Google 장소의 이름, 주소, 좌표, 평점, 종류 지우기 (Oracle)
--
-- Google 정책상 기한 없이 저장할 수 있는 것은 장소 ID뿐입니다(https://developers.google.com/maps/documentation/places/web-service/policies).
-- 확인: 실제 Oracle(Free 23.26)의 별도 시험 스키마에서 옛 데이터를 넣고 실행했습니다. 순서와 확인한 내용은 README.md를 보세요.
-- 로컬 H2에서는 서버를 켤 때 자동으로 지우므로 실행하지 않습니다.
--
-- 실행할 때: 이전 서버를 끄고 새 서버를 켜기 "전에" 한 번. 남은 열이 NOT NULL이라 실행하지 않으면 새 장소를 저장할 수 없습니다.
-- 주의: 되돌릴 수 없고, 이전 서버로 돌아갈 수도 없습니다. Oracle의 ALTER와 DROP은 자동 커밋됩니다. 실행 전에 DB를 백업하세요.
-- 지워지는 것: 장소의 이름, 주소, 좌표, 평점, 리뷰 수, 종류와 끝난 AI 작업의 결과.
-- 남는 것: 회원, 저장한 일정과 장소 ID, 리뷰, 좋아요.

DROP TABLE place_types;
ALTER TABLE place DROP COLUMN name;
ALTER TABLE place DROP COLUMN formatted_address;
ALTER TABLE place DROP COLUMN lat;
ALTER TABLE place DROP COLUMN lng;
ALTER TABLE place DROP COLUMN rating;
ALTER TABLE place DROP COLUMN user_ratings_total;
ALTER TABLE place DROP COLUMN photo_width;
ALTER TABLE place DROP COLUMN photo_height;
ALTER TABLE route_place DROP COLUMN place_name;

UPDATE ai_generation_job SET result_json = NULL WHERE finished_at IS NOT NULL;
COMMIT;
