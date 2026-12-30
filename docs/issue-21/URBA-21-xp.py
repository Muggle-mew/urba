"""URBA #21. Python 3.9+, без зависимостей, чтения и записи файлов.
python3 URBA-21-xp.py                # сводка
python3 URBA-21-xp.py --csv          # подробности в stdout
"""
import argparse
import csv
import math
import sys
from dataclasses import dataclass


def xp(enemy):
    return 40 + 5 * enemy


def cash(enemy):
    return 10 + 2 * enemy


def wins(level):
    if 1 <= level < 10:
        return 4 + (level - 1) // 2
    if 10 <= level < 20:
        return 8 + (level - 10) // 2
    if 20 <= level < 30:
        return 12 + (level - 20) // 2
    raise ValueError("Порог задан только для переходов 1–29")


def threshold(level):
    return wins(level) * xp(level)


def old(level):
    # Аналог Math.round для положительной величины, без пошагового округления.
    return math.floor(100 * 1.2 ** (level - 1) + 0.5)


@dataclass(frozen=True)
class Quest:
    level: int
    name: str
    experience: int
    gold: int
    fights: tuple = ()
    gate: bool = False


def task(level, name, fights=(), gate=False):
    weight = 3 if gate else 2
    return Quest(level, name, weight * xp(level), weight * cash(level), fights, gate)


# Порядок в списке задаёт порядок действий при совпадении уровней выдачи.
QUESTS = [
    Quest(1, "Унять рейдеров", 120, 40, (1, 1, 1)),
    task(1, "След на Свалке"),
    Quest(3, "Сыворотка", 80, 35, (4,)),
    task(5, "Чистый воздух"),
    Quest(7, "Весточка медику", 60, 25),
    task(10, "Водяная печать", gate=True),
    task(10, "Цена соли"),
    task(12, "Ложный сигнал", (12, 12)),
    task(14, "Мёртвая вода"),
    task(16, "Ночной выпас", (16, 16, 16)),
    task(18, "Отражение"),
    task(20, "Груз для литейной", gate=True),
    task(20, "Остывший караван"),
    task(22, "Три заклёпки"),
    task(24, "Слепой сектор", (24, 24)),
    task(26, "Последняя смена"),
    task(28, "Частота Гелиоса"),
]
MODES = ("none", "gates", "all")


def run(mode, offset=0):
    """Отдельный счётчик для каждой ступени. Боевые цели уже входят в победы."""
    assert mode in MODES
    rows = []
    carry, purse = 0, 40
    done = set()
    for level in range(1, 30):
        low, high = (1, 10) if level < 10 else (10, 20) if level < 20 else (20, 30)
        enemy = min(high, max(low, level + offset))
        start, starting_gold = carry, purse
        quest_xp = quest_cash = combat_xp = combat_cash = targets = extra = 0
        names = []
        for q in QUESTS:
            if q.level > level or q.name in done or mode == "none" or (mode == "gates" and not q.gate):
                continue
            if carry >= threshold(level):
                break
            for target in q.fights:
                assert low <= target <= high
                carry += xp(target)
                combat_xp += xp(target)
                combat_cash += cash(target)
                targets += 1
                assert carry < threshold(level), "Проверить уровень при сдаче задания"
            names.append(q.name)
            done.add(q.name)
            quest_xp += q.experience
            quest_cash += q.gold
            carry += q.experience
        # Оба допуска обязательны в игровой версии. none — расчёт без наград за задания.
        if mode != "none":
            assert all(q.name in done for q in QUESTS if q.gate and q.level <= level)
        while carry < threshold(level):
            carry += xp(enemy)
            combat_xp += xp(enemy)
            combat_cash += cash(enemy)
            extra += 1
        carry -= threshold(level)
        purse += quest_cash + combat_cash
        assert carry == start + combat_xp + quest_xp - threshold(level)
        assert 0 <= carry < (threshold(level + 1) if level < 29 else xp(30))
        rows.append(dict(mode=mode, offset=offset, level=level, xp_in=start,
                         threshold=threshold(level), quest_names=" | ".join(names),
                         target_wins=targets, other_wins=extra, wins=targets + extra,
                         combat_xp=combat_xp, quest_xp=quest_xp, xp_out=carry,
                         gold_in=starting_gold, combat_gold=combat_cash,
                         quest_gold=quest_cash, gold_out=purse))
    assert len(done) == {"none": 0, "gates": 2, "all": 17}[mode]
    assert sum(r["combat_xp"] + r["quest_xp"] - r["threshold"] for r in rows) == carry
    assert sum(r["combat_gold"] + r["quest_gold"] for r in rows) + 40 == purse
    return rows


def verify():
    expected = (180, 200, 275, 300, 390, 420, 525, 560, 680, 720, 760, 900,
                945, 1100, 1150, 1320, 1375, 1560, 1620, 1680, 1740, 1950, 2015,
                2240, 2310, 2550, 2625, 2880, 2960)
    assert tuple(map(threshold, range(1, 30))) == expected
    assert [old(i) for i in range(1, 5)] == [100, 120, 144, 173]
    plain, gates, full = (run(m) for m in MODES)
    assert all(r["wins"] == wins(r["level"]) and not r["xp_out"] for r in plain)
    assert sum(r["wins"] for r in plain) - sum(r["wins"] for r in gates) == 6
    assert sum(r["target_wins"] for r in full) == 11
    assert full[0]["xp_out"] == 75 and full[1]["xp_out"] == 15
    assert sum(r["quest_xp"] for r in full) == sum(q.experience for q in QUESTS)
    assert all(r["wins"] > 0 for r in full)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", action="store_true")
    args = parser.parse_args()
    verify()
    runs = [run(mode, offset) for mode in MODES for offset in (0, -2, 2)]
    if args.csv:
        writer = csv.DictWriter(sys.stdout, lineterminator="\n", fieldnames=runs[0][0].keys())
        writer.writeheader()
        for rows in runs:
            writer.writerows(rows)
    else:
        print("Уровень | порог | накоплено к следующему | победы none / gates / all | остаток all")
        cumulative = 0
        for p, g, a in zip(runs[0], runs[3], runs[6]):
            cumulative += p["threshold"]
            print(p["level"], p["threshold"], cumulative, p["wins"], g["wins"], a["wins"], a["xp_out"], sep=" | ")
        print("Режим, сдвиг, победы до 10/20/30, XP боёв/заданий/сверх 30, кошелёк на 10/20/30")
        for rows in runs:
            print(rows[0]["mode"], rows[0]["offset"],
                  [sum(r["wins"] for r in rows[:n]) for n in (9, 19, 29)],
                  sum(r["combat_xp"] for r in rows), sum(r["quest_xp"] for r in rows),
                  rows[-1]["xp_out"], [rows[n]["gold_out"] for n in (8, 18, 28)])
        print("Экстраполяция прежней формулы до 30:", old(29), "за 29→30,",
              sum(map(old, range(1, 30))), "всего")
