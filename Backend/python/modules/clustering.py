# 장소 좌표(lat, lng) 기반 KMeans 군집화 → n_days개 일정으로 분배.

from scipy.optimize import linear_sum_assignment
from sklearn.cluster import KMeans
import math


class DaySegmenter:
    def segment(self, places, n_days, fixed_days=None):
        """장소들을 n_days 만큼의 그룹으로 분할. fixed_days는 날짜를 고정한 장소 {장소 위치: 날짜(1부터)}"""
        if not places: return places
        
        trip_days = n_days
        if len(places) < n_days:
            print(f"⚠️ 장소 개수({len(places)})가 일정({n_days}일)보다 적어 조정됩니다.")
            n_days = len(places)
        
        coords = [[p['lat'], p['lng']] for p in places]
        
        # K-Means 실행
        kmeans = KMeans(n_clusters=n_days, random_state=42, n_init=10).fit(coords)
        
        # 결과 매핑. KMeans 군집 번호에는 순서가 없으므로 이동 순서로 날짜를 매긴다.
        labels = kmeans.labels_.tolist()
        order = self._travel_order(coords, labels)
        if fixed_days:
            days = self._days_with_fixed(coords, labels, order, trip_days, fixed_days)
        else:
            day_of = {label: day for day, label in enumerate(order, start=1)}
            days = [day_of[label] for label in labels]
        for p, day in zip(places, days):
            p['day'] = day

        return places

    @staticmethod
    def _days_with_fixed(coords, labels, order, n_days, fixed_days):
        """고정한 장소가 원래 날짜에 최대한 남도록 군집에 날짜를 매긴 뒤, 어긋난 고정 장소만 옮긴다."""
        def assign(order):
            """이동 순서(또는 그 반대)를 되도록 지키면서 고정한 장소가 가장 많이 맞는 군집별 날짜."""
            cost = [[(position - day) ** 2 - 1000 * sum(labels[i] == label and fixed == day + 1
                                                        for i, fixed in fixed_days.items())
                     for day in range(n_days)] for position, label in enumerate(order)]
            rows, cols = linear_sum_assignment(cost)
            return sum(cost[r][c] for r, c in zip(rows, cols)), {order[r]: int(c) + 1 for r, c in zip(rows, cols)}

        _, day_of = min(assign(order), assign(order[::-1]), key=lambda result: result[0])
        days = [fixed_days.get(i, day_of[label]) for i, label in enumerate(labels)]

        # 고정 때문에 비게 된 날은, 고정하지 않은 장소 중 자기 날의 중심에서 가장 먼 곳으로 채운다.
        def distance_from_day(i):
            same = [coords[j] for j, day in enumerate(days) if day == days[i]]
            return math.dist(coords[i], [sum(axis) / len(same) for axis in zip(*same)])

        if len(coords) >= n_days:
            for empty in sorted(set(range(1, n_days + 1)) - set(days)):
                movable = [i for i in range(len(coords)) if i not in fixed_days and days.count(days[i]) > 1]
                if not movable:
                    break
                days[max(movable, key=distance_from_day)] = empty
        return days

    @staticmethod
    def _travel_order(coords, labels):
        """군집 번호를 중심 좌표가 더 넓게 퍼진 축을 따라 정렬한다. 진행 방향은 받은 장소 순서에 맞춘다."""
        members = {}
        for i, label in enumerate(labels):
            members.setdefault(label, []).append(i)

        def mean(values):
            return sum(values) / len(values)

        centers = {label: [mean([coords[i][axis] for i in idx]) for axis in (0, 1)]
                   for label, idx in members.items()}
        lat_spread, lng_spread = (max(axis) - min(axis) for axis in zip(*centers.values()))
        main = 0 if lat_spread > lng_spread else 1
        order = sorted(centers, key=lambda label: (centers[label][main], centers[label][1 - main]))

        if mean(members[order[0]]) > mean(members[order[-1]]):
            order.reverse()
        return order

    def segment1(self, places, n_days):
        """
        장소를 n_days로 나누되, 첫날과 마지막 날은 장소 수를 적게 배정하고
        위치 기반으로 정렬하여 동선을 최적화함.
        """
        if not places: return places
        
        n_places = len(places)
        
        # 1. 예외 처리: 장소 개수가 일수보다 적으면 일수를 줄임
        if n_places < n_days:
            n_days = n_places

        if n_days == 1:
            for p in places:
                p['day'] = 1
            return places

        # 2. 동선 정렬 (위도/경도 중 더 넓게 퍼진 축 기준)
        # 이 과정이 없으면 날짜별로 장소가 뒤죽박죽 섞이게 됨
        lats = [p['lat'] for p in places]
        lngs = [p['lng'] for p in places]
        
        lat_spread = max(lats) - min(lats)
        lng_spread = max(lngs) - min(lngs)
        
        if lat_spread > lng_spread:
            sorted_places = sorted(places, key=lambda x: x['lat'])
        else:
            sorted_places = sorted(places, key=lambda x: x['lng'])

        # 3. 날짜별 장소 개수 계산 (가중치 로직)
        # 3일 이상일 때만 첫날/막날을 0.7(70%) 비중으로 설정
        # 예: 4일, 장소 20개 -> 비율 [0.7, 1.0, 1.0, 0.7] -> 개수 [4, 6, 6, 4]
        if n_days >= 3:
            weights = [0.7] + [1.0] * (n_days - 2) + [0.7]
        else:
            weights = [1.0] * n_days  # 2일 이하는 균등 배분
            
        total_weight = sum(weights)
        
        # 각 날짜별 할당 개수 계산 (일단 정수부만)
        counts = [int(n_places * (w / total_weight)) for w in weights]
        
        # 최소 1개는 보장 (계산 결과가 0개가 되는 것 방지)
        for i in range(n_days):
            if counts[i] == 0:
                counts[i] = 1
                
        # 남은 장소들(remainder)은 '가중치가 높은(가운데)' 날짜부터 하나씩 추가
        current_sum = sum(counts)
        remainder = n_places - current_sum
        
        # 가운데 날짜 우선 순위를 위해 인덱스 정렬 (가중치 내림차순)
        # 동일 가중치면 앞쪽 날짜 우선
        priority_indices = sorted(range(n_days), key=lambda i: weights[i], reverse=True)
        
        for i in range(remainder):
            idx = priority_indices[i % n_days]
            counts[idx] += 1

        # 4. 계산된 개수대로 장소에 day 할당
        start_idx = 0
        for day_idx, count in enumerate(counts):
            day_num = day_idx + 1
            end_idx = start_idx + count
            
            # 슬라이싱 범위에 day 할당
            for i in range(start_idx, end_idx):
                if i < n_places: # 인덱스 초과 방지 안전장치
                    sorted_places[i]['day'] = day_num
            
            start_idx = end_idx

        return sorted_places