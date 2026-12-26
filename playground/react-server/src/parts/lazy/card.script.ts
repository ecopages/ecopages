const lazy = window as Window & { lazyScripts?: string[] };
(lazy.lazyScripts ??= []).push('card');
export {};
