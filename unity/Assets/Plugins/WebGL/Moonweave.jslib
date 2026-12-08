// Connects a Unity WebGL game to Moonweave's save system (window.Moonweave.saves on moonweave.net).
// Put this file in Assets/Plugins/WebGL/ and use MoonweaveSave.cs from your scripts.
mergeInto(LibraryManager.library, {
  MoonweaveBridgeInit: function () {
    window.__moonweaveGameUsesSaves = true;
    // Tell the game when the player signs in or out. Replace any listener from an earlier game.
    if (window.__moonweaveAccountListener) {
      window.removeEventListener('moonweave:accountchange', window.__moonweaveAccountListener);
    }
    window.__moonweaveAccountListener = function () {
      SendMessage('MoonweaveSave', 'OnAccountChanged', '');
    };
    window.addEventListener('moonweave:accountchange', window.__moonweaveAccountListener);
  },

  // For games that switch progress themselves when the player signs in or out: the website then
  // doesn't show its "reload the game" message.
  MoonweaveBridgeHandlesAccountChanges: function () {
    window.__moonweaveGameUsesSaves = false;
  },

  MoonweaveBridgeIsAvailable: function () {
    return window.Moonweave && window.Moonweave.saves ? 1 : 0;
  },

  MoonweaveBridgeIsSignedIn: function () {
    return window.Moonweave && window.Moonweave.account && window.Moonweave.account.user ? 1 : 0;
  },

  MoonweaveBridgeLoad: function (gamePtr, requestId) {
    var game = UTF8ToString(gamePtr);
    window.Moonweave.saves.load(game).then(function (data) {
      // "<id>|1|<data>" when there's a save, "<id>|0|" when there isn't.
      SendMessage('MoonweaveSave', 'OnLoaded', requestId + (data == null ? '|0|' : '|1|' + data));
    }, function (error) {
      console.error(error);
      SendMessage('MoonweaveSave', 'OnLoaded', requestId + '|0|');
    });
  },

  // A guest save from this device waiting to be combined with the account's (see account.js).
  MoonweaveBridgeLoadDeviceSave: function (gamePtr, requestId) {
    var game = UTF8ToString(gamePtr);
    var saves = window.Moonweave && window.Moonweave.saves;
    var pending = saves && saves.deviceSave ? saves.deviceSave(game) : Promise.resolve(null);
    pending.then(function (data) {
      SendMessage('MoonweaveSave', 'OnLoaded', requestId + (data == null ? '|0|' : '|1|' + data));
    }, function (error) {
      console.error(error);
      SendMessage('MoonweaveSave', 'OnLoaded', requestId + '|0|');
    });
  },

  MoonweaveBridgeSave: function (gamePtr, dataPtr) {
    var game = UTF8ToString(gamePtr);
    var data = UTF8ToString(dataPtr);
    window.Moonweave.saves.save(game, data).catch(function (error) {
      console.error(error);
    });
  }
});
