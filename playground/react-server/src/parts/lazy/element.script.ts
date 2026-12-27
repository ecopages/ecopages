const lazy = window as Window & { lazyScripts?: string[] };
(lazy.lazyScripts ??= []).push('element');
export {};
