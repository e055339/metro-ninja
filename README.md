# 捷運忍者

乖乖搭捷運，總有人不乖。瞪他、記帳、忍到爆發，然後一次算清。

**直接玩：** https://e055339.github.io/metro-ninja/

![標題畫面：車廂裡六個失禮的乘客](docs/preview/03-title.jpg)

![開扁：剩 28 秒](docs/preview/04-brawl.jpg)

手機和電腦的瀏覽器都能玩，第一次要下載約 28 MB。

## 玩法

1. **忍**：選站著或坐著搭。有人失禮時，把頭轉過去盯住他 1 秒，就會記在帳上。
2. **爆發**：怒氣滿了，或六個人全都記帳，就忍無可忍。
3. **扁**：30 秒內盡量扁。記過帳的人受到的傷害加倍，連擊 30 下會撿到藍白拖。

| | 電腦 | 手機 |
|---|---|---|
| 轉頭 | 移動滑鼠 | 拖曳畫面 |
| 出拳 | 左鍵，可按住 | 點畫面，可按住 |
| 踢飛 | 右鍵或空白鍵 | 「踢」按鈕 |
| 走動 | WASD | 左下搖桿 |

系統開了「減少動態效果」時，畫面不會搖晃或閃爍。

## 開發

```bash
npm install
npm run dev
npm test
npm run build
```

推到 `main` 就會自動測試、建置並更新網站。

- `src/rules/`：怒氣、記帳、傷害、分數，純邏輯，有測試
- `src/offenders.ts`：八種白目的動作、台詞和位置
- `src/fight.ts`：扁人
- `src/scene/`：車廂、人物、姿勢、特效
- `tools/*.py`：用 Blender 產生人物和車廂模型的程式

## 素材

人物以 [MPFB](https://static.makehumancommunity.org/mpfb.html) 和 MakeHuman 的 CC0 素材在 Blender 裡製作，車廂、道具和聲音都是自製。畫面用 [three.js](https://threejs.org/) 繪製。

車廂、站名和廣告都是虛構的，與任何捷運公司無關。
