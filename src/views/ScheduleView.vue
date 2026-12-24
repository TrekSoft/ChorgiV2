<script setup lang="ts">
import AppHeader from '../components/AppHeader.vue'
import CalendarTab from '../components/CalendarTab.vue'
</script>

<template>
  <div class="page-bg">
    <AppHeader />
    <main class="w-full p-4 min-[1400px]:p-6 flex flex-col gap-4">
      <CalendarTab />
    </main>
  </div>
</template>
