module Page.Replay exposing (Model, Msg, board, fromBoard, init, subscriptions, update, view)

import Api exposing (Recording)
import Array exposing (Array)
import Board
import Game exposing (Event(..))
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick, onInput)
import Http
import Route
import Session exposing (Session)
import Ui exposing (Icon(..))
import Words exposing (pick)


type Model
    = Loading String
    | Missing String
    | Ready Player


type alias Player =
    { recording : Recording
    , positions : Array Board.Position
    , index : Int
    , playing : Bool
    , speed : Float

    -- Changes on every seek, which makes the board jump instead of animating.
    , cut : Int
    , copied : Bool
    }


type Msg
    = Loaded (Result Http.Error Recording)
    | FromBoard Board.Msg
    | PressedPlay
    | Sought Int
    | PickedSpeed Float
    | PressedShare
    | Copied Bool


init : String -> ( Model, Cmd Msg )
init code =
    ( Loading code, Api.recording code Loaded )


fromBoard : Board.Msg -> Msg
fromBoard =
    FromBoard


subscriptions : Sub Msg
subscriptions =
    Session.copied Copied


update : Session -> Msg -> Model -> ( Model, Cmd Msg )
update session msg model =
    case ( msg, model ) of
        ( Loaded (Ok recording), _ ) ->
            ( Ready
                { recording = recording
                , positions = positions recording
                , index = 0
                , playing = True
                , speed = 1
                , cut = 0
                , copied = False
                }
            , Cmd.none
            )

        ( Loaded (Err _), Loading code ) ->
            ( Missing code, Cmd.none )

        ( _, Ready player ) ->
            Tuple.mapFirst Ready (updatePlayer session msg player)

        _ ->
            ( model, Cmd.none )


updatePlayer : Session -> Msg -> Player -> ( Player, Cmd Msg )
updatePlayer session msg player =
    let
        end =
            Array.length player.positions - 1
    in
    case msg of
        FromBoard (Board.Settled seq) ->
            if player.playing && seq == player.index then
                if player.index >= end then
                    ( { player | playing = False }, Cmd.none )

                else
                    ( { player | index = player.index + 1 }, Cmd.none )

            else
                ( player, Cmd.none )

        FromBoard _ ->
            ( player, Cmd.none )

        PressedPlay ->
            if player.playing then
                ( { player | playing = False }, Cmd.none )

            else if player.index >= end then
                ( { player | playing = True, index = 0, cut = player.cut + 1 }, Cmd.none )

            else
                ( { player | playing = True, index = player.index + 1 }, Cmd.none )

        Sought index ->
            ( { player | playing = False, index = clamp 0 end index, cut = player.cut + 1 }, Cmd.none )

        PickedSpeed speed ->
            ( { player | speed = speed }, Cmd.none )

        PressedShare ->
            ( player
            , Session.share
                { url = session.origin ++ Route.toString (Route.Replay player.recording.code)
                , text = pick session.lang "यह लूडो का खेल देखिए" "Watch this Ludo game"
                }
            )

        Copied ok ->
            ( { player | copied = ok }, Cmd.none )

        Loaded _ ->
            ( player, Cmd.none )


{-| One position per roll, starting with everyone in their yard.
-}
positions : Recording -> Array Board.Position
positions recording =
    let
        start =
            { seq = 0
            , events = []
            , colors = List.map .color recording.players
            , pawns = List.map (\_ -> Game.opening recording.each) recording.players
            , turn = 0
            , dice = 0
            , playing = True
            }

        rolls =
            List.foldr
                (\event ( current, done ) ->
                    case event of
                        Rolled seat _ ->
                            ( [], ( seat, event :: current ) :: done )

                        _ ->
                            ( event :: current, done )
                )
                ( [], [] )
                recording.log
                |> Tuple.second

        step ( ( seat, events ), next ) ( previous, done ) =
            let
                position =
                    { previous
                        | seq = previous.seq + 1
                        , events = events
                        , pawns = List.foldl apply previous.pawns events
                        , turn = Maybe.withDefault seat next
                        , playing = next /= Nothing
                    }
            in
            ( position, position :: done )

        nexts =
            (List.drop 1 rolls |> List.map (Tuple.first >> Just)) ++ [ Nothing ]

        opening =
            { start | turn = rolls |> List.head |> Maybe.map Tuple.first |> Maybe.withDefault 0 }
    in
    List.foldl step ( opening, [ opening ] ) (List.map2 Tuple.pair rolls nexts)
        |> Tuple.second
        |> List.reverse
        |> Array.fromList


apply : Event -> List (List Int) -> List (List Int)
apply event pawns =
    case event of
        Moved m ->
            List.foldl (\( s, p ) -> set s p Game.yard) (set m.seat m.pawn m.to pawns) m.captured

        _ ->
            pawns


set : Int -> Int -> Int -> List (List Int) -> List (List Int)
set seat pawn value =
    List.indexedMap
        (\s row ->
            if s == seat then
                List.indexedMap
                    (\p old ->
                        if p == pawn then
                            value

                        else
                            old
                    )
                    row

            else
                row
        )


board : Model -> Board.Config
board model =
    let
        idle =
            Board.idle
    in
    case model of
        Ready player ->
            { idle
                | key = player.recording.code ++ "#" ++ String.fromInt player.cut
                , positions = Array.get player.index player.positions |> Maybe.map List.singleton |> Maybe.withDefault []
                , speed = player.speed
                , dolls = List.map (\p -> { face = p.face, look = p.look }) player.recording.players
                , showcase = False
            }

        _ ->
            idle


view : Session -> Model -> Html Msg
view session model =
    let
        w =
            pick session.lang
    in
    case model of
        Loading _ ->
            Html.main_ [ A.class "centre" ] [ Ui.notice (w "खेल आ रहा है…" "Loading the replay…") [] ]

        Missing code ->
            Html.main_ [ A.class "centre" ]
                [ Ui.notice (w "यह खेल यहाँ नहीं है" "No replay here")
                    [ Html.p [] [ text (w "यह खेल मिला नहीं, या अभी चल रहा है।" "This game does not exist or is still being played.") ]
                    , Ui.linkButton { label = w "खेल में जाएँ" "Open the game", class = "primary", href = Route.toString (Route.Room code) }
                    , Ui.linkButton { label = w "पुराने खेल" "Past games", class = "secondary", href = Route.toString Route.History }
                    ]
                ]

        Ready player ->
            viewPlayer session player


viewPlayer : Session -> Player -> Html Msg
viewPlayer session player =
    let
        w =
            pick session.lang

        end =
            Array.length player.positions - 1

        now =
            Array.get player.index player.positions

        pawnsOf i =
            now |> Maybe.andThen (.pawns >> List.drop i >> List.head) |> Maybe.withDefault []

        turn =
            now |> Maybe.map .turn |> Maybe.withDefault -1
    in
    Html.main_ [ A.class "game" ]
        [ Html.header [ A.class "game-top" ]
            [ Html.a [ A.class "icon-button", A.href (Route.toString Route.History), A.attribute "aria-label" (w "पुराने खेल" "Past games") ] [ Ui.icon Back ]
            , Html.div [ A.class "chips" ]
                (List.indexedMap
                    (\i p ->
                        Html.div
                            [ A.class ("chip " ++ Game.colorClass (Just p.color))
                            , A.classList [ ( "active", turn == i && player.index < end ) ]
                            ]
                            [ Ui.portrait p.face
                            , Html.div [ A.class "chip-text" ]
                                [ Html.span [ A.class "name" ] [ text (Game.nameOf session.lang p) ]
                                , Html.span [ A.class "progress" ]
                                    (List.map (\n -> Html.i [ A.classList [ ( "in", n <= Game.pawnsHome (pawnsOf i) ) ] ] []) (List.range 1 player.recording.each)
                                        ++ [ Html.small []
                                                [ text
                                                    (if p.place > 0 && (player.index == end || Game.pawnsHome (pawnsOf i) == player.recording.each) then
                                                        Words.ordinal session.lang p.place

                                                     else
                                                        ""
                                                    )
                                                ]
                                           ]
                                    )
                                ]
                            ]
                    )
                    player.recording.players
                )
            ]
        , Html.footer [ A.class "game-bottom" ]
            [ Html.div [ A.class "transport panel" ]
                [ Html.input
                    [ A.type_ "range"
                    , A.min "0"
                    , A.max (String.fromInt end)
                    , A.value (String.fromInt player.index)
                    , A.attribute "aria-label" (w "खेल में कहाँ" "Position in the game")
                    , onInput (String.toInt >> Maybe.withDefault 0 >> Sought)
                    ]
                    []
                , Html.div [ A.class "transport-row" ]
                    [ Html.small [] [ text (String.fromInt player.index ++ " / " ++ String.fromInt end) ]
                    , Ui.iconButton { label = w "पिछली चाल" "Previous roll", icon = Previous, onPress = Sought (player.index - 1) }
                    , Ui.iconButton
                        (if player.playing then
                            { label = w "रोकें" "Pause", icon = Pause, onPress = PressedPlay }

                         else
                            { label = w "चलाएँ" "Play", icon = Play, onPress = PressedPlay }
                        )
                    , Ui.iconButton { label = w "अगली चाल" "Next roll", icon = Next, onPress = Sought (player.index + 1) }
                    , Ui.segmented
                        { label = w "रफ़्तार" "Speed"
                        , options = [ ( 1, "1×" ), ( 2, "2×" ), ( 5, "5×" ) ]
                        , selected = player.speed
                        , onSelect = PickedSpeed
                        }
                    ]
                , Html.button [ A.type_ "button", A.class "text-button", onClick PressedShare ]
                    [ text
                        (if player.copied then
                            w "लिंक कॉपी हो गया" "Link copied"

                         else
                            w "यह खेल किसी को भेजें" "Send this game to someone"
                        )
                    ]
                ]
            ]
        ]
