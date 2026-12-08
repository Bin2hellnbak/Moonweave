# Moonweave saves for Unity games

These two files let a Unity game save progress through Moonweave: to the player's account when they're signed in, or on their device when they're not.

## Add to a game

1. Copy `Assets/Plugins/WebGL/Moonweave.jslib` and `Assets/Scripts/MoonweaveSave.cs` into the game's `Assets` folder, keeping the same folders.
2. Replace the game's save and load code with `MoonweaveSave`. Keep all progress in one class and save it as JSON:

```csharp
[Serializable]
public class Progress
{
    public int coins;
    public int bestScore;
}

public static class GameSaves
{
    const string Game = "molopony"; // a-z, 0-9 and - only
    public static Progress Current = new Progress();

    public static void Load(Action done)
    {
        MoonweaveSave.LoadOrMoveOldSave(Game, ReadOldSave, json =>
        {
            if (json != null) Current = JsonUtility.FromJson<Progress>(json);
            done();
        });
    }

    public static void Save() => MoonweaveSave.Save(Game, JsonUtility.ToJson(Current));

    // The game's old PlayerPrefs save, so players don't lose progress when the game switches over.
    static string ReadOldSave()
    {
        if (!PlayerPrefs.HasKey("coins")) return null;
        return JsonUtility.ToJson(new Progress
        {
            coins = PlayerPrefs.GetInt("coins"),
            bestScore = PlayerPrefs.GetInt("bestScore"),
        });
    }
}
```

3. Load once when the game starts (before showing progress), and call `Save()` whenever progress changes.
4. Build for WebGL and upload to a **new** build folder as usual.

## Notes

- `Load` answers a moment later (it may need to reach the player's account), so continue in its callback.
- `Save` can be called as often as you like. Uploads to the account are grouped together every few seconds and sent when the page is closed or hidden.
- Each save can be up to about 900 KB.
- In the Unity Editor, saves use PlayerPrefs, so you can test without the website.
- `MoonweaveSave.AccountChanged` fires if the player signs in or out while the game is open. The website then shows a "reload the game" message, unless the game calls `MoonweaveSave.HandleAccountChanges()` to say it loads the new account's progress itself.
- `MoonweaveSave.IsAvailable` is true when the game is running on moonweave.net.
- No progress is thrown away when someone who played signed out signs in to an account that already has a save for the game: the website keeps the device's save aside, and `MoonweaveSave.LoadDeviceSave` gives it to the game to combine with the account's. Saving the result clears it. A game that doesn't combine keeps the account's save.
- Darts Together's `MoonweaveProgress.cs` is a full example: it keeps the game's existing PlayerPrefs code and syncs its progress keys with the account.
