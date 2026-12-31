module Page.History exposing (Model, Msg, init, update, view)

import Api exposing (Game, Player, Stats)
import Game
import Html exposing (Html, text)
import Html.Attributes as A
import Http
import Route
import Session exposing (Session)
import Task
import Time
import Ui exposing (Icon(..))
import Words exposing (pick)


type Tab
    = Mine
    | Everyone


type alias Model =
    { tab : Tab
    , now : Int
    , mine : Listing
    , stats : Maybe Stats
    , everyone : Listing
    }


type Listing
    = Loading (List Game)
    | Loaded { games : List Game, more : Bool }
    | Failed


type Msg
    = GotTime Time.Posix
    | GotMine (Result Http.Error Api.Mine)
    | GotFeed (Result Http.Error Api.Feed)
    | PickedTab Tab
    | PressedMore
    | PressedRetry


pageSize : Int
pageSize =
    20


init : Session -> ( Model, Cmd Msg )
init session =
    ( { tab = Mine, now = 0, mine = Loading [], stats = Nothing, everyone = Loading [] }
    , Cmd.batch
        [ Task.perform GotTime Time.now
        , Api.mine session Nothing GotMine
        , Api.feed session Nothing GotFeed
        ]
    )


update : Session -> Msg -> Model -> ( Model, Cmd Msg )
update session msg model =
    case msg of
        GotTime now ->
            ( { model | now = Time.posixToMillis now }, Cmd.none )

        GotMine (Ok { games, stats }) ->
            ( { model | mine = append games model.mine, stats = Just stats }, Cmd.none )

        GotMine (Err _) ->
            ( { model | mine = Failed }, Cmd.none )

        GotFeed (Ok { games }) ->
            ( { model | everyone = append games model.everyone }, Cmd.none )

        GotFeed (Err _) ->
            ( { model | everyone = Failed }, Cmd.none )

        PickedTab tab ->
            ( { model | tab = tab }, Cmd.none )

        PressedMore ->
            case current model of
                Loaded { games } ->
                    let
                        before =
                            games |> List.reverse |> List.head |> Maybe.map .endedAt
                    in
                    case model.tab of
                        Mine ->
                            ( { model | mine = Loading games }, Api.mine session before GotMine )

                        Everyone ->
                            ( { model | everyone = Loading games }, Api.feed session before GotFeed )

                _ ->
                    ( model, Cmd.none )

        PressedRetry ->
            let
                ( fresh, cmd ) =
                    init session
            in
            ( { fresh | tab = model.tab }, cmd )


current : Model -> Listing
current model =
    case model.tab of
        Mine ->
            model.mine

        Everyone ->
            model.everyone


append : List Game -> Listing -> Listing
append new listing =
    let
        old =
            case listing of
                Loading games ->
                    games

                Loaded { games } ->
                    games

                Failed ->
                    []
    in
    Loaded { games = old ++ new, more = List.length new == pageSize }


view : Session -> Model -> Html Msg
view session model =
    let
        w =
            pick session.lang
    in
    Html.main_ [ A.class "page" ]
        [ Html.header [ A.class "page-top" ]
            [ Html.a [ A.class "icon-button", A.href (Route.toString Route.Home), A.attribute "aria-label" (w "शुरुआत पर जाएँ" "Back to start") ] [ Ui.icon Back ]
            , Html.h1 [] [ text (w "पुराने खेल" "Past games") ]
            ]
        , Ui.segmented
            { label = w "किसके खेल" "Whose games"
            , options = [ ( Mine, w "मेरे" "Mine" ), ( Everyone, w "सबके" "Everyone" ) ]
            , selected = model.tab
            , onSelect = PickedTab
            }
        , case ( model.tab, model.stats ) of
            ( Mine, Just stats ) ->
                if stats.played > 0 then
                    viewStats session stats

                else
                    text ""

            _ ->
                text ""
        , viewListing session model
        ]


viewStats : Session -> Stats -> Html msg
viewStats session stats =
    let
        w =
            pick session.lang

        stat value label =
            Html.div [] [ Html.dt [] [ text label ], Html.dd [] [ text (String.fromInt value) ] ]
    in
    Html.dl [ A.class "stats" ]
        [ stat stats.played (w "खेले" "Played")
        , stat stats.won (w "जीते" "Won")
        , stat stats.captures (w "मोहरे काटे" "Captures")
        ]


viewListing : Session -> Model -> Html Msg
viewListing session model =
    let
        w =
            pick session.lang

        rows games =
            Html.ul [ A.class "games" ] (List.map (viewGame session model) games)
    in
    case current model of
        Failed ->
            Ui.notice (w "खेल नहीं दिख पाए" "Could not load games")
                [ Ui.button { label = w "फिर कोशिश करें" "Try again", class = "primary", onPress = Just PressedRetry } ]

        Loading [] ->
            Html.p [ A.class "hint" ] [ text (w "खेल आ रहे हैं…" "Loading games…") ]

        Loading games ->
            Html.div [] [ rows games, Html.p [ A.class "hint" ] [ text (w "और आ रहे हैं…" "Loading more…") ] ]

        Loaded { games, more } ->
            if List.isEmpty games then
                Ui.notice
                    (if model.tab == Mine then
                        w "अभी तक आपका कोई खेल पूरा नहीं हुआ" "You have not finished a game yet"

                     else
                        w "अभी तक कोई खेल पूरा नहीं हुआ" "No games finished yet"
                    )
                    [ Html.p []
                        [ text
                            (if model.tab == Mine then
                                w "इस फ़ोन पर खेला हर खेल यहाँ रहेगा। उसे दोबारा देख भी सकेंगे।" "Games you play on this phone are kept here, each with a full replay."

                             else
                                w "लोगों के आपसी खेल यहाँ सबको दिखेंगे।" "Games between people show up here for everyone."
                            )
                        ]
                    , Ui.linkButton { label = w "खेल शुरू करें" "Start a game", class = "primary", href = Route.toString Route.Home }
                    ]

            else
                Html.div []
                    [ rows games
                    , if more then
                        Ui.button { label = w "और पुराने खेल" "Show older games", class = "secondary", onPress = Just PressedMore }

                      else
                        text ""
                    ]


viewGame : Session -> Model -> Game -> Html Msg
viewGame session model game =
    let
        w =
            pick session.lang

        me =
            game.players |> List.filter .you |> List.head

        players =
            List.sortBy
                (\p ->
                    if p.place == 0 then
                        9

                    else
                        p.place
                )
                game.players

        headline =
            if game.abandoned then
                w "अधूरा रहा" "Abandoned"

            else
                case ( model.tab, me ) of
                    ( Mine, Just player ) ->
                        if player.place == 1 then
                            w "आपकी जीत हुई" "You won"

                        else
                            w "आपका स्थान: " "You came " ++ Words.ordinal session.lang player.place

                    _ ->
                        (players |> List.head |> Maybe.map (Game.nameOf session.lang) |> Maybe.withDefault "") ++ w " की जीत हुई" " won"
    in
    Html.li []
        [ Html.a [ A.class "panel game-row", A.href (Route.toString (Route.Replay game.code)) ]
            [ Html.div [ A.class "game-head" ]
                [ Html.strong [] [ text headline ]
                , Html.small [] [ text (Ui.ago session.lang model.now game.endedAt) ]
                ]
            , Html.div [ A.class "game-players" ] (List.map (viewPlayer session) players)
            , Html.small [ A.class "game-foot" ]
                [ text
                    (Ui.duration session.lang (game.endedAt - game.startedAt)
                        ++ ", "
                        ++ String.fromInt game.rolls
                        ++ w " बार पासा" " rolls"
                        ++ (if game.quick then
                                w ", ऑनलाइन" ", online"

                            else
                                ""
                           )
                    )
                , Html.span [ A.class "watch" ] [ text (w "दोबारा देखें" "Watch again") ]
                ]
            ]
        ]


viewPlayer : Session -> Player -> Html msg
viewPlayer session player =
    Html.span [ A.classList [ ( "me", player.you ) ] ]
        [ Ui.pawn (Just player.color)
        , text
            (Game.nameOf session.lang player
                ++ (if player.bot && not player.computer then
                        pick session.lang " (कंप्यूटर)" " (computer)"

                    else
                        ""
                   )
            )
        ]
