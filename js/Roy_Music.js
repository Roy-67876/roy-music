    // ===== 歌曲数据（来自 Roy_Music 文件夹）=====
    const rawFiles = [
      'Roy_Music - 欲买桂花同载酒.mp3',
      'Roy_Music - 落笔平凡.mp3',
      'Roy_Music - 青衿志.mp3',
      'Roy_Music - 江畔何人初见月.mp3',
      'Roy_Music - Such A Beautiful Day.mp3',
      'Roy_Music - Lazy Crazy Days.mp3',
      'Roy_Music - Dance into the Day.mp3',
      'Roy_Music - Treehouse in the Yard.mp3',
      'Roy_Music - 自由的形状.mp3',
      'Roy_Music - 回不去的年少啊.mp3',
      'Roy_Music - 叫一声悟空.mp3',
      'Roy_Music - 一棍破云霄.mp3',
      'Roy_Music - 红鞋节拍.mp3',
      'Roy_Music - 穿过拥挤的人海.mp3',
      'Roy_Music - 向着远方去啊.mp3',
      'Roy_Music - 最确定的梦.mp3'
    ];
    const gradients = [
      'linear-gradient(135deg,#f6d365,#fda085)',
      'linear-gradient(135deg,#a18cd1,#fbc2eb)',
      'linear-gradient(135deg,#84fab0,#8fd3f4)',
      'linear-gradient(135deg,#ff9a9e,#fecfef)',
      'linear-gradient(135deg,#667eea,#764ba2)',
      'linear-gradient(135deg,#f093fb,#f5576c)',
      'linear-gradient(135deg,#4facfe,#00f2fe)',
      'linear-gradient(135deg,#43e97b,#38f9d7)',
      'linear-gradient(135deg,#fa709a,#fee140)',
      'linear-gradient(135deg,#30cfd0,#330867)'
    ];
    const hiddenBuiltin = loadSet('rm_hidden'); // 已隐藏的内置歌曲（按文件名）
    const tracks = rawFiles
      .filter(f => !hiddenBuiltin.has(f))
      .map((f, i) => ({
        idx: i,
        file: f,
        title: f.replace(/^Roy_Music\s*-\s*/, '').replace(/\.mp3$/i, ''),
        artist: 'Roy',
        album: 'Roy Music',
        grad: gradients[i % gradients.length],
        duration: 0
      }));

    // ===== 状态 =====
    let currentIndex = -1;
    let isPlaying = false;
    let playMode = 0; // 0 列表循环, 1 单曲循环, 2 随机播放
    // 收藏 / 最近 改用稳定 key（file 或 id），避免删除/导入后排错
    let favorites = new Set(
      [...loadSet('rm_fav')]
        .map(k => typeof k === 'number' ? (tracks[k] ? trackKey(tracks[k]) : null) : k)
        .filter(Boolean)
    );
    let recent = loadArr('rm_recent')
      .map(k => typeof k === 'number' ? (tracks[k] ? trackKey(tracks[k]) : null) : k)
      .filter(Boolean);
    let searchTerm = '';
    let allPage = 0;
    let favPage = 0;
    const ALL_PAGE_SIZE = 20;

    const audio = new Audio();
    audio.preload = 'metadata';

    // ===== 播放进度记忆 / 睡眠定时器 状态 =====
    let lastSavedTime = -1;        // 上次写入 localStorage 的进度（用于节流）
    let sleepTimer = null;         // setTimeout 句柄
    let sleepEndsAt = 0;           // 定时到期的绝对时间戳
    let sleepTick = null;          // 剩余时间刷新的 setInterval 句柄

    // ===== 存储 =====
    function loadSet(k) { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch (e) { return new Set(); } }
    function loadArr(k) { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } }
    function saveFav() { try { localStorage.setItem('rm_fav', JSON.stringify([...favorites])); } catch (e) { } }
    function saveRecent() { try { localStorage.setItem('rm_recent', JSON.stringify(recent)); } catch (e) { } }
    // 保存当前播放进度（歌曲 key + 秒数），供刷新/关闭后恢复
    function savePlayPos() {
      if (currentIndex < 0) return;
      const t = tracks[currentIndex];
      if (!t) return;
      const time = audio.currentTime || 0;
      try { localStorage.setItem('rm_playpos', JSON.stringify({ key: trackKey(t), time })); } catch (e) { }
    }

    // ===== 工具 =====
    function fmtTime(s) {
      if (!s || isNaN(s)) return '0:00';
      const m = Math.floor(s / 60);
      const sec = Math.floor(s % 60);
      return m + ':' + (sec < 10 ? '0' + sec : sec);
    }
    function encodeFile(f) { return encodeURI(f); }
    // 每首歌的稳定身份：内置用文件名(file)、导入用 id；删除/导入后不会因 idx 重排而错位
    function trackKey(t) { return t ? (t.id || t.file) : null; }

    // ===== 视图切换 =====
    const viewTitles = { discover: '发现音乐', all: '全部歌曲', fav: '我喜欢的音乐', recent: '最近播放', lyrics: '歌词', about: '关于我们' };
    let currentView = 'discover';
    let lastNonLyricsView = 'discover';
    function switchView(v) {
      if (v !== 'lyrics' && (location.hash || '').indexOf('#lyrics/') === 0) {
        history.replaceState(null, '', location.pathname + location.search);
      }
      if (v !== 'lyrics') lastNonLyricsView = v;
      document.querySelectorAll('.sidebar-nav .nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === v));
      document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
      document.getElementById('view' + v.charAt(0).toUpperCase() + v.slice(1)).classList.add('active');
      document.getElementById('pageTitle').textContent = viewTitles[v] || 'Roy Music';
      if (v === 'fav') renderFav();
      if (v === 'recent') renderRecent();
      if (v === 'lyrics') {
        if (currentIndex >= 0 && currentIndex < tracks.length) renderLyrics(currentIndex);
        else document.getElementById('lyricsContent').innerHTML = '<div class="lyrics-empty">请先选择一首歌曲，再查看歌词</div>';
      }
      // 搜索框仅在“全部歌曲”页面显示
      const ts = document.getElementById('topSearch');
      if (ts) ts.style.display = (v === 'all') ? '' : 'none';
      if (v === 'all') {
        const si = document.getElementById('searchInput');
        const cb = document.getElementById('searchClear');
        if (si && cb) cb.style.display = si.value.trim() ? 'block' : 'none';
      }
      try { localStorage.setItem('rm_view', v); } catch (e) { }
      currentView = v;
    }

    // ===== 词按钮：用哈希路由进入/退出该歌曲的歌词“页面” =====
    function switchToLyrics() {
      if (currentIndex < 0 || currentIndex >= tracks.length) {
        showToast('请先选择一首歌曲');
        return;
      }
      if (currentView === 'lyrics') {
        goBackFromLyrics();
      } else {
        location.hash = 'lyrics/' + currentIndex;
      }
    }
    // 根据 URL 哈希渲染对应歌曲的歌词“页面”
    function handleRoute() {
      const m = (location.hash || '').match(/^#lyrics\/(.+)$/);
      if (m) {
        openLyrics(parseInt(decodeURIComponent(m[1]), 10));
      } else if (currentView === 'lyrics') {
        switchView(lastNonLyricsView || 'discover');
      }
    }
    function activateLyricsView() {
      document.querySelectorAll('.sidebar-nav .nav-item').forEach(el => el.classList.remove('active'));
      document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
      document.getElementById('viewLyrics').classList.add('active');
      document.getElementById('pageTitle').textContent = '歌词';
      const ts = document.getElementById('topSearch');
      if (ts) ts.style.display = 'none';
    }
    function openLyrics(idx) {
      const t = tracks[idx];
      if (!t) {
        location.hash = '';
        return;
      }
      if (currentView !== 'lyrics') lastNonLyricsView = currentView;
      activateLyricsView();
      renderLyrics(idx);
      currentView = 'lyrics';
    }
    function goBackFromLyrics() {
      if ((location.hash || '').indexOf('#lyrics/') === 0) {
        location.hash = '';
      } else {
        switchView(lastNonLyricsView || 'discover');
      }
    }
    function escapeHTML(s) {
      return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    // ===== 纯文本歌词字典（按歌名索引，不使用 lrc 文件）=====
    // 后续新增歌词：直接在此对象里加一行 '歌名': `多行纯文本...` 即可。
    const LYRICS = {
      '欲买桂花同载酒': `秋风又起 吹落了一地清愁
长亭外 古道边 旧游何处求
江水向东 载不走岁月悠悠
只剩我 独自看 繁华都看透

曾记否 鲜衣怒马 挥斥方遒
那一年 千杯不醉 笑语不休
如今只剩 孤影伴清秋
谁来与我 共饮这杯酒

欲买桂花同载酒
终不似 少年游
那些斑驳的旧梦 散落在江流
欲买桂花同载酒
叹时光 不可留
就算花开如旧 人已白头

故地重游 寻不到昨日眼眸
折一枝 灞桥柳 离别多长久
春去秋来 多少次欲语还休
弦断了 意难平 相思怎么收

曾记否 鲜衣怒马 挥斥方遒
那一年 千杯不醉 笑语不休
如今只剩 孤影伴清秋
谁来与我 共饮这杯酒

欲买桂花同载酒
终不似 少年游
那些斑驳的旧梦 散落在江流
欲买桂花同载酒
叹时光 不可留
就算花开如旧 人已白头

欲买桂花同载酒
终不似 少年游
那些斑驳的旧梦 散落在江流
欲买桂花同载酒
叹时光 不可留
就算花开如旧 人已白头`,
      '落笔平凡': `苔浸旧阶
暮锁城关
凌云志 折入案间
朱帘轻掩
隔断尘喧
高台论 万里河山

客负尘繁
囊载艰难
烟火煮 岁岁清寒
史笔轻简
略尽悲欢
布衣人 自有峰峦

曾追云巅
几经辗转
非登明堂 才算圆满

不慕金冠
不逐浮欢
布衣独行 长路漫漫
野风穿垣
俗论休撰
心藏一汪 澄澜
庙堂云远
俯仰尘寰
清风入袖 落笔平凡

孤灯消晚
心事毋谈
是非声 任由评断
花谢春残
山河漫漫
各行路 各寻答案

不慕金冠
不逐浮欢
布衣独行 长路漫漫
野风穿垣
俗论休撰
心藏一汪 澄澜
庙堂云远
俯仰尘寰
清风入袖 落笔平凡

长风 吹散虚言
长路 何须称羡
大道千般 岂拘御座之前
草木 自在青天

弃却金冠
笑看云烟
布衣踏遍 万水千山
野风归村
千秋休撰
自留一汪 澄澜
庙堂云散
安守尘寰
清辉满袖 余生悠然

风自漫
月自闲`,
      '青衿志': `风云涌 凭栏望
青春仗志立东方
潮声烈 云浪荡
胸中星火正昂扬
溯千载 风骨长
先贤遗训记胸膛
今吾辈 承向往
踏开前路赴担当

长风劲 路途广
少年砺行向穹苍
大江奔 朝日朗
初心灼灼向炎黄
辞安隅 越重岗
何畏征途雾茫茫
怀忠恳 勇启航
愿护神州万世昌

敢以少年铿锵骨 
不负家国养育吾
山河广 终不负 
长风载志踏云途

青衿志 护封疆
热血铮铮卫家邦
千秋事 接力创
丹心遥映昊天长
青年骨 耀星河
敢迎风雨渡洪波
炎黄种 永不磨
此生矢志报中国

文脉绵延 薪火相传
今朝少年 续写新篇
胸怀寰宇 志揽云天
复兴伟业 我辈争先

青衿志 护封疆
热血铮铮卫家邦
千秋事 接力创
丹心遥映昊天长
青年骨 耀星河
敢迎风雨渡洪波
炎黄种 永不磨
此生矢志报中国`,
      '江畔何人初见月': `夜泊的灯火落在长江
远山把云影写得很长
江畔何人初见月，江月何年初照人
一叶轻舟摇向旧时光

岸边的芦花沾满微霜
渔歌从雾里慢慢回响
我望着天边那轮清光
像望着无人说破的想望

若月光记得千年的脸庞
可曾记得我此刻的彷徨
让江风替我把名字藏
藏进那一片无边月光

江月照我啊
照过人间万丈江
江月照我啊
照我一身旧衣裳
把心事交给浪
把孤舟交给长江
江月照我啊
愿相逢不再迷惘

城里的钟声越过石墙
谁家的窗前还亮着灯光
我曾在人海低头匆忙
却在今夜听见心的回响

原来月色从不问离伤
只是静静铺满每道江
原来我们都曾在远方
等一束清辉落进胸膛

若明天依旧隔着山岗
我会带着这夜的月光
让漂泊终于有了方向
让思念终于不必躲藏

江月照我啊
照过人间万丈江
江月照我啊
照我一身旧衣裳
把心事交给浪
把孤舟交给长江
江月照我啊
愿相逢不再迷惘

后来的人也会临江望
也会把沉默写进月光
原来相隔千年的目光
都在同一轮明月下相望

江月照我啊
照过人间万丈江
江月照我啊
照我一身旧衣裳
把心事交给浪
把孤舟交给长江
江月照我啊
愿相逢不再迷惘`,
    '回不去的年少啊': `巷口那盏旧路灯还亮着
风吹过墙边褪色的涂鸦
放学铃声落在黄昏以后
我们追着影子跑回家

书包里藏着没写完的画
口袋里还有半颗糖啊
那时总嫌夏天太漫长
却不知道岁月会出发

回不去的年少啊
回不去的年少啊
操场边的风还在说话
吹过我们没说完的话
回不去的年少啊
回不去的年少啊
原来长大不是离开家
是把童年放进心里啊

旧照片压在抽屉最下面
笑脸被时光染得有点淡
小卖部的冰汽水和蝉鸣
像一场醒不过来的夏天

后来我走过很多的车站
学会把想念藏得很平凡
偶尔听见那首熟悉的歌
眼眶还是会突然变暖

回不去的年少啊
回不去的年少啊
操场边的风还在说话
吹过我们没说完的话
回不去的年少啊
回不去的年少啊
原来长大不是离开家
是把童年放进心里啊

如果再见那个奔跑的我
我会告诉他别急着长大
那些离开的人和旧时光
都会在梦里轻轻回答

回不去的年少啊
回不去的年少啊
操场边的风还在说话
吹过我们没说完的话
回不去的年少啊
回不去的年少啊
原来长大不是离开家
是把童年放进心里啊`,
'向着远方去啊':`长风掠过旧城墙
三十功名尘与土
远山沉默在天旁
八千里路云和月

我把名字写进霜
又让岁月擦成伤
若前方仍有风浪
便把热血作船桨

谁说年少只该回望
我偏要逆着人海启航

向着远方去啊
向着远方去啊
风沙不能困住翅膀
心火仍在胸口滚烫
向着远方去啊
把昨日都放下
纵有千山万重浪
我仍迎着曙光出发

街灯照着旧行囊
鞋底沾满陌生土壤
有人笑我太倔强
不肯低头学遗忘

我也曾在夜里想
理想是否只是空响
可当晨光越过山岗
心中那面旗仍飞扬

若命运要我独自闯
就让脚步回答苍茫

向着远方去啊
向着远方去啊
风沙不能困住翅膀
心火仍在胸口滚烫
向着远方去啊
把昨日都放下
纵有千山万重浪
我仍迎着曙光出发

多年以后谁会记得
曾有少年不问结果
他把孤独背成行囊
把沉默走成了光

向着远方去啊
向着远方去啊
风沙不能困住翅膀
心火仍在胸口滚烫
向着远方去啊
让天地都听见吧
纵有千山万重浪
我仍迎着曙光出发`,
      '最确定的梦': `城市灯火太拥挤
我习惯了独自行走
直到你的出现
打破了时间的沙漏
人群之中太喧嚣
我听不见心的跳动
直到你的眼眸
带来了温柔的星空

不再怕迷失方向
因为你在我身旁
这一刻让世界都停下

我们紧紧相拥 穿过流言和寒冬
哪怕未来变幻莫测 哪怕逆着风
你的手心 传递给我的感动
是我此生 最确定的梦

清晨醒来的微光
倒映在你沉睡脸庞
平凡的每一天
都值得被我们珍藏

不再怕岁月漫长
因为你在我身旁
这一刻让遗憾都融化

我们紧紧相拥 穿过流言和寒冬
哪怕未来变幻莫测 哪怕逆着风
你的手心 传递给我的感动
是我此生 最确定的梦

也许生活会有阵雨
我会撑伞在这里
两颗心交汇的轨迹 永远不分离

我们紧紧相拥 穿过流言和寒冬
哪怕未来变幻莫测 哪怕逆着风
你的手心 传递给我的感动
是我此生 最确定的梦

最确定的梦
有你才完整
晚安 我的梦`,
'叫一声悟空':`风过五行 霜雪落满肩
石头里生出的火 烧不穿这长夜
踏碎凌霄 那是哪一年
经卷翻开几千篇 写不出我的脸

头顶的冷硬 勒紧了执念
佛理讲了千万遍 渡不过这世间
他们叫我成仙 赐我无悲无怨
我偏要砸碎金身 斩断这伪善的缘

叫一声悟空 荡开万里云烟
这一棒 叫天庭地府 都听见
纵然拔一根毫毛 变不出当年
我也要 踩着筋斗云 逆天而行哪怕深渊
叫一声悟空 烧穿九重天
金箍锁得住肉身 锁不住狂野的眼

黄沙万里 掩埋了狂言
齐天两个字 太重 压在五指山前
众生都在求佛 求一个保全
我笑这满天神佛 谁敢看我的眼

头顶的冷硬 勒紧了执念
佛理讲了千万遍 渡不过这世间
他们叫我成仙 赐我无悲无怨
我偏要砸碎金身 斩断这伪善的缘

叫一声悟空 荡开万里云烟
这一棒 叫天庭地府 都听见
纵然拔一根毫毛 变不出当年
我也要 踩着筋斗云 逆天而行哪怕深渊
叫一声悟空 烧穿九重天
金箍锁得住肉身 锁不住狂野的眼

是妖是仙 不过一念之间
八十一难 洗不掉骨血里的野
若这真理 必须要用自由来换
我宁愿 永生永世 做个泼猴在这凡间

叫一声悟空 荡开万里云烟
这一棒 叫天庭地府 都听见
纵然拔一根毫毛 变不出当年
我也要 踩着筋斗云 逆天而行哪怕深渊
叫一声悟空 烧穿九重天
金箍锁得住肉身 锁不住狂野的眼

西天太远
故乡太远
花果山的桃花
又落了一年`,
'一棍破云霄':`残云压过花果山
石阶还留旧刀痕
谁把姓名写天上
谁问我肯不肯认
锁链曾缠我的腕
雷火曾照我的身
可这双眼望人间
仍有不灭一盏灯

敢问天多高
敢问路多遥
我踏碎风暴
也不低下头颅笑
敢问天多高
一棍破云霄
纵然万山阻挡
心还向着太阳烧

城门外的晚霞红
像谁沉默的伤口
他们说英雄该回头
把锋芒藏进袖
可我见过众生苦
也听过孩童哭
若连真话都不说
这齐天又为何求

原来最难不是翻过五指山
是把慈悲留在怒火之间
若我注定生来不肯弯腰
便替黑夜守到天亮

敢问天多高
敢问路多遥
我踏碎风暴
也不低下头颅笑
敢问天多高
一棍破云霄
纵然万山阻挡
心还向着太阳烧`,
'Such A Beautiful Day':`Sunlight dancing on the window pane
Chasing away the morning rain
Got my coffee in a yellow cup
The whole wide world is waking up

Oh it's a beautiful day to be alive
Got that sweet summer honey in the hive
We can take it slow or we can fly
Underneath this crystal ocean sky

Walking down the street without a care
Feeling the breeze running through my hair
Every stranger's got a friendly smile
Think I'm gonna stay out for a while

Oh it's a beautiful day to be alive
Got that sweet summer honey in the hive
We can take it slow or we can fly
Underneath this crystal ocean sky

No need to worry about tomorrow
Leave behind all the little sorrows
Just follow the rhythm of the strum
And let the good times come

Oh it's a beautiful day to be alive
Got that sweet summer honey in the hive
We can take it slow or we can fly
Underneath this crystal ocean sky

Yeah it's a beautiful day
Such a beautiful day`,
'Lazy Crazy Days':`Sunlight dancing on the window pane
We don't have to worry 'bout the rain
Got my favorite shades upon my eyes
Looking up into the crystal skies

Pack the bags and leave the town behind
Nothing but the good vibes on my mind

Oh it's summer and the weather is sweet
Got the golden sand beneath my feet
Singing melodies without a care
Catch the ocean breeze up in my hair
Yeah it's summer, let the sunshine in
Let the lazy, crazy days begin

Ice cream melting in the afternoon
We can stay awake and chase the moon
Driving with the windows rolled way down
Playing every station in this town

Pack the bags and leave the town behind
Nothing but the good vibes on my mind

Oh it's summer and the weather is sweet
Got the golden sand beneath my feet
Singing melodies without a care
Catch the ocean breeze up in my hair
Yeah it's summer, let the sunshine in
Let the lazy, crazy days begin

Time moves slow
When there's nowhere to go
Just the waves and the light
Everything is feeling so right

Oh it's summer and the weather is sweet
Got the golden sand beneath my feet
Singing melodies without a care
Catch the ocean breeze up in my hair
Yeah it's summer, let the sunshine in
Let the lazy, crazy days begin

Let the lazy days begin
Oh yeah, summer's here again`,
'Dance into the Day':`Sunlight dancing on the floor
Shoes are waiting by the door
Coffee singing in my hand
Little sparks across the land
I can hear the sidewalk say
There is magic in today

Every shadow turns to gold
Every story starts to roll

Dance into the day
Dance into the day
Let the blue skies lead the way
Leave your worries far away
Dance into the day
Come on, laugh and play

Neighbors waving from the street
Summer rhythm in the heat
Windows open, voices rise
Paper kites across the sky
I do not need a perfect plan
Just your hand inside my hand

Every heartbeat finds the sound
Every dream is spinning round

Dance into the day
Dance into the day
Let the blue skies lead the way
Leave your worries far away
Dance into the day
Come on, laugh and play

When the evening paints the town in gray
We will keep a little sun in play
One small song can light the way
So take my hand and stay

Dance into the day
Dance into the day
Let the blue skies lead the way
Leave your worries far away
Dance into the day
Come on, laugh and play
Dance into the day
We are golden all the way`,
'Treehouse in the Yard':`Sun on the pavement, chalk on the ground
Riding my bike, not a care to be found
Ice cream melting right over my hand
Building up castles out in the sand

Oh, the days were long and the world was wide
With a pocket of dreams and nowhere to hide
We were chasing the wind, we were flying so high
Underneath the endless blue sky

Take me back to the treehouse in the yard
Back to the days when life wasn't hard
We were kings of the summer, wild and free
Just my imaginary friends, this old town, and me
Yeah, the simplest things were everything we'd need

Catching the fireflies tight in a jar
Wishing on every invisible star
Mud on our sneakers and grass on our knees
Running straight through the whispering trees

Oh, the days were long and the world was wide
With a pocket of dreams and nowhere to hide
We were chasing the wind, we were flying so high
Underneath the endless blue sky

Take me back to the treehouse in the yard
Back to the days when life wasn't hard
We were kings of the summer, wild and free
Just my imaginary friends, this old town, and me
Yeah, the simplest things were everything we'd need

Time flies by, but the pictures remain
A sweet little melody stuck in my brain
Whenever I'm tired and the gray clouds appear
I just close my eyes and I'm instantly here

Take me back to the treehouse in the yard
Back to the days when life wasn't hard
We were kings of the summer, wild and free
Just my imaginary friends, this old town, and me
Yeah, the simplest things were everything we'd need

Wild and free
Just this old town and me
Take me back
Take me back`,
'自由的形状':`推开窗让微风吹醒这早晨
脚步变得轻巧丢掉了烦闷
不用去管时钟现在的指针
今天没有计划就是我的人设

拥抱阳光 感受这自由的形状
听海浪 还是随手画个太阳
别匆忙 快乐本来就很平常
这首小调陪着你去流浪

天空蓝得像是一块薄荷糖
云朵懒懒散散刚好挡住光
摘下一片树叶吹在嘴唇上
每个音符都在半空中荡漾

拥抱阳光 感受这自由的形状
听海浪 还是随手画个太阳
别匆忙 快乐本来就很平常
这首小调陪着你去流浪

哪怕没有地图也没有行囊
闭上双眼微风就是方向
滴滴答答 随便怎么唱

拥抱阳光 感受这自由的形状
听海浪 还是随手画个太阳
别匆忙 快乐本来就很平常
这首小调陪着你去流浪`,
      '红鞋节拍': `七点半的闹钟 像个无赖
阳光穿过百叶窗 却叫不醒倦怠
咖啡还冒着热气 灵魂还没回来
周一的清晨 总是有点难挨

但生活是一场 随性的摇摆
换上最爱的红鞋 踩出我的节拍
把疲惫打包 统统扔出窗台
深呼吸对自己说 你其实很不赖

地铁里的步调 匆忙得奇怪
我戴上耳机 躲进这小小痛快
刷奏鼓点敲击 驱散了阴霾
哪怕只是周一 也要活得精彩

因为生活是一场 随性的摇摆
换上最爱的红鞋 踩出我的节拍
把疲惫打包 统统扔出窗台
深呼吸对自己说 你其实很不赖

总有些日子 提不起劲去猜
总有些烦恼 像乌云飘过来
可哪怕再累 也要给自己喝彩
准备好迎接 所有的未知与意外

生活就是一场 随性的摇摆
换上最爱的红鞋 踩出我的节拍
把疲惫打包 彻底扔出窗台
今天也要对自己说 你真的很不赖`,
'穿过拥挤的人海':`窗上的雨划过昏黄街灯
熟悉的路又映出旧城
路边那家店还亮着一盏灯
像你当时笑着等我进门

我曾以为时间会带走名称
却在雨声里听见你的声
原来有些回忆不会变冷
只是藏进心里等一阵风

雨越下越轻 我越听越清
那些没说完的话慢慢苏醒
如果回头不是为了遗忘
就让这场雨替我们照亮

雨会带你回家
穿过拥挤的人海啊
雨会带你回家
把遗憾轻轻放下
每一滴落在肩上
都像温柔的回答
雨会带你回家
让我学会勇敢啊

后来我也走过许多清晨
学着和孤单握手作证
看见屋檐滴落透明的梦
才明白想念并不等于疼

原来你留下的不只伤痕
还有让我相信爱的认真
当雨落下来城市变得安稳
我也终于能笑着转身

雨越下越轻 我越听越清
那些没说完的话慢慢苏醒
如果回头不是为了遗忘
就让这场雨替我们照亮

雨会带你回家
穿过拥挤的人海啊
雨会带你回家
把遗憾轻轻放下
每一滴落在肩上
都像温柔的回答
雨会带你回家
让我学会勇敢啊

也许我们都曾害怕天黑
才把告别写得那么迂回
如今雨停后天空仍会晴朗
而你是我心里不灭的光啊

雨会带你回家
穿过拥挤的人海啊
雨会带你回家
把遗憾轻轻放下
每一滴落在肩上
都像温柔的回答
雨会带你回家
让我迎着晴天出发啊`    
};

    function renderLyrics(i) {
      const t = tracks[i];
      const box = document.getElementById('lyricsContent');
      if (!t) {
        box.innerHTML = '<div class="lyrics-empty">暂无可显示的歌词</div>';
        return;
      }
      const text = LYRICS[t.title] || '（暂无歌词，可在代码 LYRICS 字典中为《' + t.title + '》添加纯文本歌词）';
      box.innerHTML = `
        <div class="lyrics-box">
          <div class="lyrics-head">
            <div class="lyrics-meta">
              <h3>${escapeHTML(t.title)}</h3>
              <p>${escapeHTML(t.artist)} · ${escapeHTML(t.album)}</p>
            </div>
          </div>
          <div class="lyrics-body"></div>
        </div>`;
      box.querySelector('.lyrics-body').textContent = text;
    }

    // ===== 渲染：列表行 =====
    function rowHTML(t, showAlbum) {
      const fav = favorites.has(trackKey(t)) ? 'fav' : '';
      const playing = (t.idx === currentIndex) ? 'playing' : '';
      return `
        <div class="song-row ${playing}" data-idx="${t.idx}" onclick="playTrack(${t.idx})">
          <div class="idx">
            <span class="num">${t.idx + 1}</span>
          </div>
          <div class="song-main">
            <div class="s-meta">
              <div class="s-title">${t.title}</div>
              <div class="s-artist">${t.artist}</div>
            </div>
          </div>
          ${showAlbum ? `<div class="song-album">${t.album}</div>` : ''}
          <div class="song-dur">${t.duration ? fmtTime(t.duration) : '--:--'}</div>
          <div class="song-heart ${fav}" onclick="event.stopPropagation();toggleFav(${t.idx})" title="收藏">
            <svg viewBox="0 0 24 24" fill="${favorites.has(trackKey(t)) ? 'currentColor' : 'none'}"><path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 10-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
          </div>
          <div class="song-del" onclick="event.stopPropagation();askDelete(${t.idx})" title="删除">
            <svg viewBox="0 0 24 24" fill="none"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </div>
        </div>`;
    }
    function listHeadHTML() {
      return `<div class="list-head"><div style="text-align:center;">序号</div><div>歌曲</div><div>专辑</div><div style="text-align:right;">时长</div><div></div><div></div></div>`;
    }
    function renderAll() {
      const list = searchTerm
        ? tracks.filter(t => t.title.toLowerCase().includes(searchTerm) || t.artist.toLowerCase().includes(searchTerm))
        : tracks;
      document.getElementById('allCount').textContent = searchTerm ? `(${list.length})` : `(${tracks.length})`;
      const pager = document.getElementById('allPager');
      if (!list.length) {
        document.getElementById('allList').innerHTML = '<div class="empty-hint">没有找到匹配的歌曲</div>';
        pager.innerHTML = '';
        return;
      }
      const totalPages = Math.max(1, Math.ceil(list.length / ALL_PAGE_SIZE));
      if (allPage >= totalPages) allPage = totalPages - 1;
      if (allPage < 0) allPage = 0;
      const start = allPage * ALL_PAGE_SIZE;
      const pageItems = list.slice(start, start + ALL_PAGE_SIZE);
      document.getElementById('allList').innerHTML = pageItems.map(t => rowHTML(t, true)).join('');
      pager.innerHTML = renderPager(allPage, totalPages);
    }
    function renderPager(cur, total) {
      if (total <= 1) return '';
      let html = `<button onclick="goAllPage(${cur - 1})" ${cur === 0 ? 'disabled' : ''} title="上一页">‹</button>`;
      for (let p = 0; p < total; p++) {
        html += `<button class="${p === cur ? 'active' : ''}" onclick="goAllPage(${p})">${p + 1}</button>`;
      }
      html += `<button onclick="goAllPage(${cur + 1})" ${cur === total - 1 ? 'disabled' : ''} title="下一页">›</button>`;
      return html;
    }
    function goAllPage(p) {
      if (p < 0) return;
      allPage = p;
      renderAll();
      const ca = document.querySelector('.content-area');
      if (ca) ca.scrollTop = 0;
    }
    function renderFav() {
      const list = tracks.filter(t => favorites.has(trackKey(t)));
      document.getElementById('favCount').textContent = `(${list.length})`;
      const fhc = document.getElementById('favHeroCount');
      if (fhc) fhc.textContent = list.length;
      const pager = document.getElementById('favPager');
      if (!list.length) {
        document.getElementById('favList').innerHTML = '<div class="empty-hint">还没有收藏的歌曲，点击 ❤ 收藏吧</div>';
        pager.innerHTML = '';
        return;
      }
      const totalPages = Math.max(1, Math.ceil(list.length / ALL_PAGE_SIZE));
      if (favPage >= totalPages) favPage = totalPages - 1;
      if (favPage < 0) favPage = 0;
      const start = favPage * ALL_PAGE_SIZE;
      const pageItems = list.slice(start, start + ALL_PAGE_SIZE);
      document.getElementById('favList').innerHTML = pageItems.map(t => rowHTML(t, true)).join('');
      pager.innerHTML = renderFavPager(favPage, totalPages);
    }
    function renderFavPager(cur, total) {
      if (total <= 1) return '';
      let html = `<button onclick="goFavPage(${cur - 1})" ${cur === 0 ? 'disabled' : ''} title="上一页">‹</button>`;
      for (let p = 0; p < total; p++) {
        html += `<button class="${p === cur ? 'active' : ''}" onclick="goFavPage(${p})">${p + 1}</button>`;
      }
      html += `<button onclick="goFavPage(${cur + 1})" ${cur === total - 1 ? 'disabled' : ''} title="下一页">›</button>`;
      return html;
    }
    function goFavPage(p) {
      if (p < 0) return;
      favPage = p;
      renderFav();
      const ca = document.querySelector('.content-area');
      if (ca) ca.scrollTop = 0;
    }
    function renderRecent() {
      const list = recent.map(k => tracks.find(t => trackKey(t) === k)).filter(Boolean);
      document.getElementById('recentList').innerHTML = list.length
        ? list.map(t => rowHTML(t, true)).join('')
        : '<div class="empty-hint">还没有播放记录</div>';
    }
    function onSearch() {
      searchTerm = document.getElementById('searchInput').value.trim().toLowerCase();
      const cb = document.getElementById('searchClear');
      if (cb) cb.style.display = searchTerm ? 'block' : 'none';
      allPage = 0;
      renderAll();
    }
    function clearSearch() {
      const inp = document.getElementById('searchInput');
      inp.value = '';
      searchTerm = '';
      allPage = 0;
      const cb = document.getElementById('searchClear');
      if (cb) cb.style.display = 'none';
      renderAll();
      inp.focus();
    }

    // ===== 导入歌曲持久化（IndexedDB）=====
    const DB_NAME = 'roy_music_db';
    const DB_STORE = 'imported';
    let _db = null;
    function openDB() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
        if (_db) { resolve(_db); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => { _db = req.result; resolve(_db); };
        req.onerror = () => reject(req.error);
      });
    }
    function dbPut(rec) {
      return openDB().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }));
    }
    function dbGetAll() {
      return openDB().then(db => new Promise((resolve, reject) => {
        const req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      }));
    }
    function dbDelete(id) {
      return openDB().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }));
    }

    // ===== 导入本地歌曲 =====
    function importSongs(input) {
      const files = Array.from(input.files || []);
      input.value = ''; // 允许重复选择同一文件
      if (!files.length) return;
      const audioRe = /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i;
      const picked = files.filter(f => audioRe.test(f.name));
      if (!picked.length) { showToast('未识别到音频文件'); return; }
      let added = 0;
      picked.forEach(file => {
        const base = file.name.replace(/\.[^.]+$/, '');
        const title = base.replace(/^.*?\s*-\s*/, '');
        const id = 'imp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_' + added;
        tracks.push({
          idx: tracks.length,
          id: id,
          file: URL.createObjectURL(file),
          title: title || base,
          artist: '本地导入',
          album: '导入歌曲',
          grad: gradients[tracks.length % gradients.length],
          duration: 0,
          local: true
        });
        // 持久化到 IndexedDB，刷新后仍在
        dbPut({ id: id, blob: file, title: title || base, artist: '本地导入', album: '导入歌曲', grad: gradients[tracks.length % gradients.length], name: file.name })
          .catch(() => showToast('保存导入歌曲失败（浏览器存储可能已满）'));
        added++;
      });
      // 重新对齐 idx 与数组下标
      tracks.forEach((t, i) => t.idx = i);
      // 刷新各视图与计数
      renderAll();
      renderDiscover();
      document.getElementById('footCount').textContent = tracks.length;
      document.getElementById('heroCount').textContent = tracks.length;
      preloadDurations();
      showToast('已导入 ' + picked.length + ' 首歌曲');
    }

    // ===== 刷新后从 IndexedDB 恢复导入的歌曲 =====
    function restoreImported() {
      if (!window.indexedDB) return Promise.resolve();
      return dbGetAll().then(list => {
        if (!list.length) return;
        list.forEach(rec => {
          if (tracks.some(t => t.id === rec.id)) return; // 去重
          tracks.push({
            idx: tracks.length,
            id: rec.id,
            file: URL.createObjectURL(rec.blob),
            title: rec.title,
            artist: rec.artist,
            album: rec.album,
            grad: rec.grad,
            duration: 0,
            local: true
          });
        });
        tracks.forEach((t, i) => t.idx = i);
        renderAll();
        renderDiscover();
        document.getElementById('footCount').textContent = tracks.length;
        document.getElementById('heroCount').textContent = tracks.length;
        preloadDurations();
      }).catch(() => { });
    }

    // ===== 发现页卡片 =====
    function renderDiscover() {
      // 推荐（前 8 首，复用全部歌曲页的列表样式）
      const rows = tracks.slice(0, 8).map(t => rowHTML(t, true)).join('');
      document.getElementById('recommendGrid').innerHTML = listHeadHTML() + rows;
    }

    // ===== 播放控制 =====
    function playTrack(i) {
      if (i < 0 || i >= tracks.length) return;
      if (i === currentIndex) { togglePlay(); return; }
      currentIndex = i;
      audio.src = encodeFile(tracks[i].file);
      audio.play().then(() => {
        isPlaying = true;
        updatePlayUI();
        addRecent(i);
      }).catch(err => {
        showToast('无法播放：' + (err.message || '本地文件访问受限'));
      });
      updatePlayerInfo();
    }
    function togglePlay() {
      if (currentIndex === -1) { playTrack(0); return; }
      if (audio.paused) { audio.play(); } else { audio.pause(); }
    }
    function nextTrack() {
      if (tracks.length === 0) return;
      let n;
      if (playMode === 2) {
        do { n = Math.floor(Math.random() * tracks.length); } while (tracks.length > 1 && n === currentIndex);
      } else {
        n = currentIndex + 1;
        if (n >= tracks.length) n = 0;
      }
      playTrack(n);
    }
    function prevTrack() {
      if (tracks.length === 0) return;
      let n = currentIndex - 1;
      if (n < 0) n = tracks.length - 1;
      playTrack(n);
    }
    function playAll() {
      if (tracks.length) { switchView('all'); playTrack(0); }
    }
    function playFav() {
      const list = tracks.filter(t => favorites.has(trackKey(t)));
      if (list.length) { switchView('fav'); playTrack(list[0].idx); }
    }

    // ===== 重置播放条（删除正在播放的歌曲时）=====
    function resetPlayBar() {
      audio.pause();
      currentIndex = -1;
      isPlaying = false;
      updatePlayUI();
      document.getElementById('pbTitle').textContent = '未在播放';
      document.getElementById('pbArtist').textContent = 'Roy Music';
      const ph = document.getElementById('pbHeart');
      ph.classList.remove('fav');
      ph.querySelector('path').setAttribute('fill', 'none');
      document.getElementById('seekBar').value = 0;
      document.getElementById('seekBar').style.setProperty('--p', '0%');
      document.getElementById('curTime').textContent = '0:00';
      document.getElementById('durTime').textContent = '0:00';
    }

    // ===== 删除歌曲 =====
    function askDelete(idx) {
      const t = tracks[idx];
      if (!t) return;
      const isImported = !!(t.local && t.id);
      showConfirm({
        title: isImported ? '删除导入歌曲' : '隐藏内置歌曲',
        body: isImported
          ? `确定要删除「${t.title}」吗？已导入的本地文件将从播放器中彻底移除，无法恢复。`
          : `确定要从列表中隐藏「${t.title}」吗？原文件不会被删除，可在全部歌曲页顶部一键恢复。`,
        okText: isImported ? '删除' : '隐藏',
        onOk: () => deleteTrack(idx)
      });
    }

    // ===== 通用确认弹窗 =====
    let _confirmOnOk = null;
    function showConfirm(opts) {
      _confirmOnOk = opts.onOk || null;
      document.getElementById('confirmTitle').textContent = opts.title || '确认';
      document.getElementById('confirmBody').textContent = opts.body || '是否继续？';
      const ok = document.getElementById('confirmOkBtn');
      ok.textContent = opts.okText || '确认';
      ok.onclick = () => { const cb = _confirmOnOk; closeConfirm(); cb && cb(); };
      document.getElementById('confirmModal').style.display = 'flex';
    }
    function closeConfirm() {
      document.getElementById('confirmModal').style.display = 'none';
      _confirmOnOk = null;
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.getElementById('confirmModal').style.display === 'flex') {
        closeConfirm();
      }
    });

    // ===== 睡眠定时器（N 分钟后停止播放，N 手动输入）=====
    function isModalOpen() {
      return document.getElementById('confirmModal').style.display === 'flex'
        || document.getElementById('sleepModal').style.display === 'flex';
    }
    function remainingSleepText() {
      const ms = Math.max(0, sleepEndsAt - Date.now());
      const m = Math.floor(ms / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      return m + ' 分 ' + (s < 10 ? '0' + s : s) + ' 秒';
    }
    function openSleepModal() {
      const m = document.getElementById('sleepModal');
      m.style.display = 'flex';
      const inp = document.getElementById('sleepMinutes');
      const st = document.getElementById('sleepStatus');
      const cb = document.getElementById('sleepCancelBtn');
      if (sleepTimer) {
        inp.value = Math.max(1, Math.ceil((sleepEndsAt - Date.now()) / 60000));
        st.textContent = '定时进行中：剩余约 ' + remainingSleepText();
        cb.style.display = '';
      } else {
        st.textContent = '';
        cb.style.display = 'none';
      }
      inp.focus(); inp.select();
    }
    function closeSleepModal() {
      document.getElementById('sleepModal').style.display = 'none';
    }
    function startSleep() {
      const inp = document.getElementById('sleepMinutes');
      let min = parseInt(inp.value, 10);
      if (!min || min <= 0) { showToast('请输入有效的分钟数'); return; }
      if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null; }
      if (sleepTick) { clearInterval(sleepTick); sleepTick = null; }
      const ms = min * 60000;
      sleepEndsAt = Date.now() + ms;
      // 到点统一入口：暂停并清理。用 sleepEndsAt 是否已清零做去重，避免重复触发。
      const fire = () => {
        if (!sleepEndsAt) return;            // 已经触发过
        audio.pause();
        sleepTimer = null; sleepEndsAt = 0;
        if (sleepTick) { clearInterval(sleepTick); sleepTick = null; }
        const cb = document.getElementById('sleepCancelBtn'); if (cb) cb.style.display = 'none';
        const st = document.getElementById('sleepStatus'); if (st) st.textContent = '';
        showToast('已到设定时间，停止播放');
      };
      // 主定时器：前台时精确触发
      sleepTimer = setTimeout(fire, ms);
      // 兜底：以时间戳为判据，后台标签被节流产/系统休眠后恢复时也能可靠暂停
      sleepTick = setInterval(() => {
        if (Date.now() >= sleepEndsAt) { fire(); return; }
        const st = document.getElementById('sleepStatus');
        if (st && document.getElementById('sleepModal').style.display === 'flex') {
          st.textContent = '定时进行中：剩余约 ' + remainingSleepText();
        }
      }, 1000);
      document.getElementById('sleepCancelBtn').style.display = '';
      showToast('已设置 ' + min + ' 分钟后停止播放');
      closeSleepModal();
    }
    function cancelSleep() {
      if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null; }
      if (sleepTick) { clearInterval(sleepTick); sleepTick = null; }
      sleepEndsAt = 0;
      const cb = document.getElementById('sleepCancelBtn'); if (cb) cb.style.display = 'none';
      const st = document.getElementById('sleepStatus'); if (st) st.textContent = '';
      showToast('已取消睡眠定时');
    }

    function deleteTrack(idx) {
      const t = tracks[idx];
      if (!t) return;
      if (idx === currentIndex) {
        resetPlayBar();
      } else if (currentIndex > idx) {
        currentIndex -= 1; // 删除前置歌曲，保持当前播放指针正确
      }
      if (t.local && t.id) {
        dbDelete(t.id).catch(() => { }); // 清掉 IndexedDB 里的 Blob 副本
        showToast('已删除导入歌曲');
      } else {
        hiddenBuiltin.add(t.file);
        try { localStorage.setItem('rm_hidden', JSON.stringify([...hiddenBuiltin])); } catch (e) { }
        showToast('已从列表隐藏');
      }
      tracks.splice(idx, 1);
      tracks.forEach((x, i) => x.idx = i);
      renderAll();
      renderDiscover();
      document.getElementById('footCount').textContent = tracks.length;
      document.getElementById('heroCount').textContent = tracks.length;
      preloadDurations();
      updateRestoreBar();
    }

    // ===== 恢复隐藏的内置歌曲 =====
    function restoreHidden() {
      if (!hiddenBuiltin.size) return;
      hiddenBuiltin.clear();
      try { localStorage.setItem('rm_hidden', JSON.stringify([])); } catch (e) { }
      // 保留已导入的歌曲，重新并入全部内置歌
      const imported = tracks.filter(t => t.local);
      const base = rawFiles.map((f, i) => ({
        idx: i,
        file: f,
        title: f.replace(/^Roy_Music\s*-\s*/, '').replace(/\.[^.]+$/, ''),
        artist: 'Roy',
        album: 'Roy Music',
        grad: gradients[i % gradients.length],
        duration: 0
      }));
      tracks.length = 0;
      base.forEach(t => tracks.push(t));
      imported.forEach(t => tracks.push(t));
      tracks.forEach((t, i) => t.idx = i);
      renderAll();
      renderDiscover();
      document.getElementById('footCount').textContent = tracks.length;
      document.getElementById('heroCount').textContent = tracks.length;
      preloadDurations();
      updateRestoreBar();
      showToast('已恢复全部隐藏歌曲');
    }

    function updateRestoreBar() {
      const bar = document.getElementById('restoreBar');
      if (!bar) return;
      const n = hiddenBuiltin.size;
      if (n > 0) {
        bar.style.display = 'flex';
        document.getElementById('restoreCount').textContent = n;
      } else {
        bar.style.display = 'none';
      }
    }

    // ===== 收藏 / 最近 =====
    function toggleFav(i) {
      const t = tracks[i];
      if (!t) return;
      const key = trackKey(t);
      if (favorites.has(key)) favorites.delete(key); else favorites.add(key);
      saveFav();
      // 更新所有可见行
      document.querySelectorAll(`.song-row[data-idx="${i}"] .song-heart`).forEach(el => {
        const on = favorites.has(key);
        el.classList.toggle('fav', on);
        el.querySelector('path').setAttribute('fill', on ? 'currentColor' : 'none');
      });
      if (i === currentIndex) updatePlayHeart();
      if (document.getElementById('viewFav').classList.contains('active')) renderFav();
    }
    function addRecent(i) {
      const t = tracks[i];
      if (!t) return;
      const key = trackKey(t);
      recent = recent.filter(x => x !== key);
      recent.unshift(key);
      if (recent.length > 20) recent = recent.slice(0, 20);
      saveRecent();
    }

    // ===== 播放模式：0 列表循环 / 1 单曲循环 / 2 随机播放 =====
    const MODE_ICONS = {
      0: '<svg viewBox="0 0 24 24" fill="none"><path d="M17 2l4 4-4 4M3 11V9a4 4 0 014-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 01-4 4H3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      1: '<svg viewBox="0 0 24 24" fill="none"><path d="M17 2l4 4-4 4M3 11V9a4 4 0 014-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 01-4 4H3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="15" font-size="10" font-weight="700" text-anchor="middle" fill="currentColor">1</text></svg>',
      2: '<svg viewBox="0 0 24 24" fill="none"><path d="M16 3h5v5M21 3l-7 7M8 21H3v-5M3 21l7-7M16 21h5v-5M21 21l-7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    };
    const MODE_LABELS = ['列表循环', '单曲循环', '随机播放'];
    function cycleMode() {
      playMode = (playMode + 1) % 3;
      updateModeUI();
    }
    function updateModeUI() {
      const btn = document.getElementById('btnMode');
      btn.innerHTML = MODE_ICONS[playMode];
      btn.title = '播放模式：' + MODE_LABELS[playMode];
      showToast(MODE_LABELS[playMode]);
    }

    // ===== UI 更新 =====
    function updatePlayerInfo() {
      const t = tracks[currentIndex];
      if (!t) return;
      document.getElementById('pbTitle').textContent = t.title;
      document.getElementById('pbArtist').textContent = t.artist;
      updatePlayHeart();
      // 更新列表高亮
      document.querySelectorAll('.song-row').forEach(el => {
        el.classList.toggle('playing', parseInt(el.dataset.idx, 10) === currentIndex);
      });
    }
    function updatePlayHeart() {
      const on = favorites.has(trackKey(tracks[currentIndex]));
      const h = document.getElementById('pbHeart');
      h.classList.toggle('fav', on);
      h.querySelector('path').setAttribute('fill', on ? 'currentColor' : 'none');
    }
    function updatePlayUI() {
      const icon = document.getElementById('playIcon');
      icon.innerHTML = isPlaying
        ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
        : '<path d="M8 5v14l11-7z"/>';
      document.querySelectorAll('.song-row').forEach(el => {
        el.classList.toggle('playing', isPlaying && parseInt(el.dataset.idx, 10) === currentIndex);
      });
    }

    // ===== 进度 / 音量 =====
    function onSeek() {
      if (!audio.duration) return;
      audio.currentTime = (document.getElementById('seekBar').value / 100) * audio.duration;
    }
    function onVolume() {
      const vb = document.getElementById('volBar');
      audio.volume = vb.value / 100;
      vb.style.setProperty('--p', vb.value + '%');
    }

    // 刷新/关闭后恢复上次播放的歌曲与进度（保持暂停，不自动播放）
    function restorePlayPos() {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('rm_playpos') || 'null'); } catch (e) { }
      if (!saved || !saved.key) return;
      const idx = tracks.findIndex(t => trackKey(t) === saved.key);
      if (idx < 0 || !tracks[idx]) return;
      currentIndex = idx;
      audio.src = encodeFile(tracks[idx].file);
      audio.preload = 'metadata';
      updatePlayerInfo();
      const seekTo = Math.max(0, saved.time || 0);
      const apply = () => {
        try {
          if (audio.duration && isFinite(audio.duration)) {
            audio.currentTime = Math.min(seekTo, Math.max(0, audio.duration - 0.5));
          }
        } catch (e) { }
        const pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
        const sb = document.getElementById('seekBar');
        sb.value = pct; sb.style.setProperty('--p', pct + '%');
        document.getElementById('curTime').textContent = fmtTime(audio.currentTime);
        document.getElementById('durTime').textContent = fmtTime(audio.duration);
      };
      if (audio.readyState >= 1) apply();
      else audio.addEventListener('loadedmetadata', apply, { once: true });
      isPlaying = false;
      updatePlayUI();
      lastSavedTime = -1;
      if (seekTo > 1) showToast('已恢复上次播放进度：' + fmtTime(seekTo));
    }

    // ===== 音频事件 =====
    audio.addEventListener('play', () => { isPlaying = true; updatePlayUI(); });
    audio.addEventListener('pause', () => { isPlaying = false; updatePlayUI(); savePlayPos(); });
    audio.addEventListener('timeupdate', () => {
      if (!audio.duration) return;
      const pct = (audio.currentTime / audio.duration) * 100;
      const sb = document.getElementById('seekBar');
      sb.value = pct;
      sb.style.setProperty('--p', pct + '%');
      document.getElementById('curTime').textContent = fmtTime(audio.currentTime);
      // 节流保存播放进度：每跨过 3 秒才写一次，避免频繁写 localStorage
      if (Math.abs(audio.currentTime - lastSavedTime) >= 3) { lastSavedTime = audio.currentTime; savePlayPos(); }
    });
    audio.addEventListener('loadedmetadata', () => {
      document.getElementById('durTime').textContent = fmtTime(audio.duration);
      if (currentIndex >= 0) tracks[currentIndex].duration = audio.duration;
    });
    audio.addEventListener('ended', () => {
      if (playMode === 1) { audio.currentTime = 0; audio.play(); }
      else nextTrack();
    });

    // ===== 预加载时长 =====
    function preloadDurations() {
      tracks.forEach((t, i) => {
        const a = new Audio();
        a.src = encodeFile(t.file);
        a.preload = 'metadata';
        a.addEventListener('loadedmetadata', () => {
          t.duration = a.duration;
          document.querySelectorAll(`.song-row[data-idx="${i}"] .song-dur`).forEach(el => el.textContent = fmtTime(a.duration));
        });
      });
    }

    // ===== 快捷键 =====
    document.addEventListener('keydown', e => {
      if (e.code === 'Space' && e.target.tagName !== 'INPUT') {
        if (isModalOpen()) return; // 弹窗打开时不触发播放/暂停
        e.preventDefault(); togglePlay();
        // 防止空格触发播放/暂停时，当前聚焦的按钮（如主题切换键）残留键盘焦点描边
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
      }
    });
    // 关闭/刷新前保存当前播放进度
    window.addEventListener('beforeunload', savePlayPos);

    // ===== Toast =====
    let toastTimer = null;
    function showToast(msg) {
      let t = document.getElementById('rmToast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'rmToast';
        t.style.cssText = 'position:fixed;left:50%;bottom:110px;transform:translateX(-50%);background:rgba(20,20,28,0.95);color:#fff;padding:9px 18px;border-radius:9px;font-size:13px;z-index:9999;opacity:0;transition:opacity .2s;pointer-events:none;';
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.style.opacity = '1';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { t.style.opacity = '0'; }, 1400);
    }

    // ===== 主题切换（暗夜 / 浅色）=====
    const SUN_SVG = '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="2"/><path d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    const MOON_SVG = '<svg viewBox="0 0 24 24" fill="none"><path d="M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
    function applyTheme(t) {
      const root = document.documentElement;
      if (t === 'light') {
        root.setAttribute('data-theme', 'light');
        document.getElementById('themeIcon').innerHTML = SUN_SVG;
      } else {
        root.removeAttribute('data-theme');
        document.getElementById('themeIcon').innerHTML = MOON_SVG;
      }
      try { localStorage.setItem('rm_theme', t); } catch (e) { }
    }
    function toggleTheme() {
      const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      applyTheme(cur === 'light' ? 'dark' : 'light');
    }

    // ===== 初始化 =====
    function greeting() {
      const h = new Date().getHours();
      if (h < 6) return '夜深了';
      if (h < 12) return '早上好';
      if (h < 14) return '中午好';
      if (h < 18) return '下午好';
      return '晚上好';
    }
    window.addEventListener('DOMContentLoaded', () => {
      let savedTheme = 'dark';
      try { savedTheme = localStorage.getItem('rm_theme') || 'dark'; } catch (e) { }
      applyTheme(savedTheme);
      document.getElementById('footCount').textContent = tracks.length;
      document.getElementById('heroCount').textContent = tracks.length;
      document.getElementById('greetText').textContent = greeting();
      const fgt = document.getElementById('favGreetText');
      if (fgt) fgt.textContent = greeting();
      const agt = document.getElementById('aboutGreetText');
      if (agt) agt.textContent = greeting();
      const ahc = document.getElementById('aboutHeroCount');
      if (ahc) ahc.textContent = tracks.length;
      document.getElementById('pbHeart').querySelector('path').setAttribute('fill', 'none');
      audio.volume = 0.8;
      document.getElementById('volBar').style.setProperty('--p', '80%');
      document.getElementById('seekBar').style.setProperty('--p', '0%');
      updateModeUI();
      renderDiscover();
      renderAll();
      preloadDurations();
      // 恢复之前导入的本地歌曲（IndexedDB，跨刷新保留）
      restoreImported().then(() => {
        // 导入歌曲异步恢复后，再尝试恢复上次播放的歌曲与进度
        restorePlayPos();
      });
      // 恢复上次所在页面（歌词页改由 URL 哈希驱动）
      let savedView = 'discover';
      try { savedView = localStorage.getItem('rm_view') || 'discover'; } catch (e) { }
      if (!viewTitles[savedView] && savedView !== 'lyrics') savedView = 'discover';
      let initialHash = location.hash || '';
      if (savedView === 'lyrics') {
        if (currentIndex >= 0 && currentIndex < tracks.length) {
          initialHash = '#lyrics/' + currentIndex; // 用哈希恢复歌词“页面”
        } else {
          savedView = 'discover';
        }
      }
      if (/^#lyrics\//.test(initialHash)) {
        history.replaceState(null, '', initialHash);
        handleRoute();
      } else {
        switchView(savedView);
      }
      window.addEventListener('hashchange', handleRoute);
      updateRestoreBar(); // 若之前有隐藏的内置歌，刷新后也显示恢复条
    });
