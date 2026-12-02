<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">苗木标记本</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">育苗技术员在田间离线标记苗木生长、虫害观测和土壤样本，回到网络后核对本机留存记录。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "样地登记", path: "/plot" }, { label: "苗木标记", path: "/seedling" }, { label: "生长记录", path: "/growth" }, { label: "虫害观测", path: "/pest" }, { label: "土壤样本", path: "/soil" }, { label: "现场拍照", path: "/photo" }, { label: "浇水日志", path: "/water" }, { label: "施肥记录", path: "/fertilizer" }, { label: "移栽记录", path: "/transplant" }, { label: "死亡报告", path: "/death" }, { label: "树种目录", path: "/species" }, { label: "供苗记录", path: "/supplier" }, { label: "苗圃分区", path: "/zone" }, { label: "气候记录", path: "/climate" }, { label: "修剪记录", path: "/pruning" }, { label: "支撑桩", path: "/stake" }, { label: "覆根记录", path: "/mulch" }, { label: "覆根领材", path: "/mulchreq" }, { label: "根系检查", path: "/root" }, { label: "冠幅测量", path: "/canopy" }, { label: "采种记录", path: "/seed" }]
</script>
