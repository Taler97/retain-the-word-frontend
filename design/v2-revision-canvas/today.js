/* Revision canvas: placeholders on nav links stay in the prototype. */
(function () {
  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[data-stub]');
    if (link) event.preventDefault();
  });
})();
