// Draws the page in the Developer's colour theme before its first paint: the preload read it from main.
// A classic script in <head>, so it runs before the body is parsed; the policy allows only scripts of the page's own.
;(function () {
  var appearance = window.blueprint && window.blueprint.appearance
  if (appearance) document.documentElement.dataset.theme = appearance.theme
})()
